import { intlLocale, listOf, t, tn } from "./i18n";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  ProfileAutomationActionV2,
  ProfileAutomationCadenceV2,
  ProfileAutomationConditionV2,
  ProfileAutomationEventV2,
  ProfileAutomationMetricV2,
  ProfileAutomationOperatorV2,
  ProfileAutomationRuleV2,
} from "@s3aled/contracts";
import { SelectField, SizeField, TextField } from "./control-fields";
import { formatSize } from "./upload-model";
import { Icon, type IconName } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { loadAutomationOverview, retryAutomation, simulateAutomation, type AutomationOverview, type AutomationSimulation } from "./control-api";
import { friendlyApiError } from "./upload-api";

/* ---- Vocabulary: one place for every label, unit and conversion ------------------------------------ */

const CADENCES: Record<ProfileAutomationCadenceV2, string> = {
  DAILY: t("Chaque jour"),
  WEEKLY: t("Chaque semaine"),
  MONTHLY: t("Chaque mois"),
  QUARTERLY: t("Chaque trimestre"),
  SEMIANNUAL: t("Chaque semestre"),
  ANNUAL: t("Chaque année"),
};
const EVENTS: Record<ProfileAutomationEventV2, string> = {
  USER_CREATED: t("Compte créé"),
  UPLOAD_COMPLETED: t("Envoi terminé"),
  TRANSFER_CREATED: t("Partage créé"),
  TRANSFER_REVOKED: t("Partage révoqué"),
  TRANSFER_EXPIRED: t("Partage expiré"),
  DOWNLOAD_COMPLETED: t("Téléchargement terminé"),
  CREDIT_ADJUSTED: t("Crédits ajustés"),
  PASSWORD_CHANGED: t("Mot de passe modifié"),
};
const METRICS: Record<ProfileAutomationMetricV2, { label: string; unit: string; scale: number; step: string }> = {
  CREDIT_BALANCE_MICROS: { label: t("Solde du portefeuille"), unit: "currency", scale: 1_000_000, step: "0.01" },
  CREDIT_RESERVED_MICROS: { label: t("Montant réservé"), unit: "currency", scale: 1_000_000, step: "0.01" },
  STORAGE_USED_BYTES: { label: t("Stockage utilisé"), unit: "bytes", scale: 1, step: "1" },
  STORAGE_USAGE_PERCENT: { label: t("Quota de stockage"), unit: "%", scale: 1, step: "1" },
  STORAGE_RESERVED_BYTES: { label: t("Envois en cours"), unit: "bytes", scale: 1, step: "1" },
  ACTIVE_TRANSFERS: { label: t("Liens actifs"), unit: t("liens"), scale: 1, step: "1" },
};
const OPERATORS: Record<ProfileAutomationOperatorV2, string> = { LT: "<", LTE: "≤", EQ: "=", GTE: "≥", GT: ">" };
const ACTIONS: Record<ProfileAutomationActionV2["type"], { label: string; icon: IconName }> = {
  GRANT_WALLET_FUNDS: { label: t("Ajouter au portefeuille"), icon: "wallet" },
  SET_BUDGET_LIMIT: { label: t("Ramener le solde à…"), icon: "refresh" },
  RESET_PERIOD_COUNTERS: { label: t("Remettre les compteurs à zéro (sans effet)"), icon: "refresh" },
  SEND_THRESHOLD_ALERT: { label: t("Envoyer une alerte"), icon: "alert" },
  SEND_EMAIL: { label: t("Envoyer un e-mail"), icon: "message" },
};
const TEXT_VARIABLES = ["{{user.name}}", "{{user.username}}", "{{user.email}}", "{{wallet.balance}}", "{{wallet.available}}", "{{period.customer_charge}}", "{{storage.used_gib}}", "{{storage.percent}}"];
const NUMERIC_VARIABLES = ["wallet.balance", "wallet.available", "wallet.held", "period.customer_charge", "budget.limit", "budget.remaining", "storage.used_gib", "storage.percent"];

/** Currency of the prices, set once around the editors. */
const CurrencyContext = createContext("EUR");
export const AutomationCurrency = CurrencyContext.Provider;
const currencySign = (code: string) => new Intl.NumberFormat(intlLocale(), { style: "currency", currency: code }).formatToParts(0).find((part) => part.type === "currency")?.value ?? code;
const money = (micros: number, currency: string) => `${(micros / 1_000_000).toLocaleString(intlLocale(), { maximumFractionDigits: 2 })} ${currencySign(currency)}`;
const metricText = (condition: Extract<ProfileAutomationConditionV2, { type: "METRIC" }>, currency: string) => {
  const meta = METRICS[condition.metric];
  if (meta.unit === "bytes") return `${meta.label} ${OPERATORS[condition.operator]} ${formatSize(condition.value)}`;
  return `${meta.label} ${OPERATORS[condition.operator]} ${(condition.value / meta.scale).toLocaleString(intlLocale(), { maximumFractionDigits: 2 })} ${meta.unit === "currency" ? currencySign(currency) : meta.unit}`;
};
function conditionText(condition: ProfileAutomationConditionV2, currency: string) {
  if (condition.type === "RECURRENCE") return CADENCES[condition.cadence];
  if (condition.type === "EVENT") return t("À chaque « {EVENTS} »", { EVENTS: EVENTS[condition.event].toLowerCase() });
  return metricText(condition, currency);
}
function actionText(action: ProfileAutomationActionV2, currency: string) {
  if (action.type === "GRANT_WALLET_FUNDS") return action.amountMode === "FORMULA" ? t("ajouter un montant calculé") : t("ajouter {valueMicros}", { valueMicros: money(action.valueMicros, currency) });
  if (action.type === "SET_BUDGET_LIMIT") return action.amountMode === "FORMULA" ? t("ramener le solde à un montant calculé") : t("ramener le solde à {valueMicros}", { valueMicros: money(action.valueMicros, currency) });
  if (action.type === "RESET_PERIOD_COUNTERS") return t("compteurs à zéro (sans effet)");
  return action.type === "SEND_EMAIL" ? t("e-mail « {subject} »", { subject: action.subject || t("sans objet") }) : t("alerte « {subject} »", { subject: action.subject || t("sans objet") });
}
/** When the engine actually fires the rule, in words: recurrences once per period, thresholds on crossing, events every time. */
function cadenceHint(rule: ProfileAutomationRuleV2) {
  if (rule.conditions.some((condition) => condition.type === "EVENT")) return t("S’exécute à chaque événement correspondant, au passage de maintenance suivant.");
  const recurrence = rule.conditions.find((condition) => condition.type === "RECURRENCE");
  if (recurrence) return t("S’exécute au plus une fois par période ({CADENCES}).", { CADENCES: CADENCES[recurrence.cadence].toLowerCase() });
  return t("S’exécute quand le seuil est franchi, puis attend qu’il soit repassé.");
}

const browserId = (prefix: string) => `${prefix}_${globalThis.crypto.randomUUID().replaceAll("-", "")}`;

/* ---- Templates ------------------------------------------------------------------------------------- */

/** Actions that move money belong to a profile, never to the common rules. */
const movesMoney = (type: ProfileAutomationActionV2["type"]) => type !== "SEND_EMAIL" && type !== "SEND_THRESHOLD_ALERT";

type Template = { key: string; icon: IconName; label: string; description: string; build(): Omit<ProfileAutomationRuleV2, "id" | "enabled"> };
const TEMPLATES: Template[] = [
  {
    key: "budget",
    icon: "refresh",
    label: t("Solde mensuel"),
    description: t("Ramène le solde au même montant chaque mois."),
    build: () => ({ label: t("Solde mensuel"), logic: "AND", templateId: "WALLET_MONTHLY_RESET", conditions: [{ id: browserId("condition"), type: "RECURRENCE", cadence: "MONTHLY" }], actions: [{ id: browserId("action"), type: "SET_BUDGET_LIMIT", amountMode: "FIXED", valueMicros: 100_000_000 }] }),
  },
  {
    key: "grant",
    icon: "wallet",
    label: t("Allocation régulière"),
    description: t("Ajoute des fonds au portefeuille à intervalle fixe."),
    build: () => ({ label: t("Allocation régulière"), logic: "AND", templateId: "WALLET_REGULAR_GRANT", conditions: [{ id: browserId("condition"), type: "RECURRENCE", cadence: "MONTHLY" }], actions: [{ id: browserId("action"), type: "GRANT_WALLET_FUNDS", amountMode: "FIXED", valueMicros: 10_000_000 }] }),
  },
  {
    key: "low",
    icon: "arrow-down",
    label: t("Recharge si solde bas"),
    description: t("Ajoute des fonds quand le solde passe sous un seuil."),
    build: () => ({ label: t("Recharge si solde bas"), logic: "AND", templateId: "WALLET_LOW_BALANCE", conditions: [{ id: browserId("condition"), type: "METRIC", metric: "CREDIT_BALANCE_MICROS", operator: "LTE", value: 10_000_000 }], actions: [{ id: browserId("action"), type: "GRANT_WALLET_FUNDS", amountMode: "FIXED", valueMicros: 20_000_000 }] }),
  },
  {
    key: "storage",
    icon: "storage",
    label: t("Alerte de quota"),
    description: t("Prévient le compte quand son stockage dépasse 80 %."),
    build: () => ({ label: t("Alerte de quota"), logic: "AND", templateId: "STORAGE_ALERT", conditions: [{ id: browserId("condition"), type: "METRIC", metric: "STORAGE_USAGE_PERCENT", operator: "GTE", value: 80 }], actions: [{ id: browserId("action"), type: "SEND_THRESHOLD_ALERT", subject: t("{{user.name}} — stockage à {{storage.percent}} %"), message: t("Bonjour {{user.name}}, votre espace utilise {{storage.used_gib}} Gio, soit {{storage.percent}} % de votre quota.") }] }),
  },
  {
    key: "balance",
    icon: "wallet",
    label: t("Alerte de solde bas"),
    description: t("Prévient le compte quand son solde passe sous un seuil."),
    build: () => ({ label: t("Alerte de solde bas"), logic: "AND", conditions: [{ id: browserId("condition"), type: "METRIC", metric: "CREDIT_BALANCE_MICROS", operator: "LTE", value: 5_000_000 }], actions: [{ id: browserId("action"), type: "SEND_THRESHOLD_ALERT", subject: t("Votre solde est bas"), message: t("Bonjour {{user.name}}, votre solde disponible est de {{wallet.available}}. Pensez à demander des crédits avant votre prochain envoi.") }] }),
  },
  {
    key: "welcome",
    icon: "message",
    label: t("E-mail de bienvenue"),
    description: t("Envoie un message dès qu’un compte est créé."),
    build: () => ({ label: t("E-mail de bienvenue"), logic: "AND", conditions: [{ id: browserId("condition"), type: "EVENT", event: "USER_CREATED" }], actions: [{ id: browserId("action"), type: "SEND_EMAIL", subject: t("Bienvenue {{user.name}}"), message: t("Bonjour {{user.name}}, votre compte {{user.username}} est prêt. Vous pouvez envoyer vos premiers fichiers dès maintenant.") }] }),
  },
  {
    key: "links",
    icon: "link",
    label: t("Trop de liens actifs"),
    description: t("Alerte quand un compte garde plus de 50 liens ouverts."),
    build: () => ({ label: t("Trop de liens actifs"), logic: "AND", conditions: [{ id: browserId("condition"), type: "METRIC", metric: "ACTIVE_TRANSFERS", operator: "GT", value: 50 }], actions: [{ id: browserId("action"), type: "SEND_THRESHOLD_ALERT", subject: t("{{user.name}} — beaucoup de liens actifs"), message: t("Bonjour {{user.name}}, pensez à révoquer les partages dont vous n’avez plus besoin.") }] }),
  },
];
const blankRule = (common: boolean): Omit<ProfileAutomationRuleV2, "id" | "enabled"> => ({ label: t("Nouvelle règle"), logic: "AND", conditions: [{ id: browserId("condition"), type: "RECURRENCE", cadence: "MONTHLY" }], actions: [common ? { id: browserId("action"), type: "SEND_EMAIL", subject: t("Notification"), message: t("Bonjour {{user.name}},") } : { id: browserId("action"), type: "GRANT_WALLET_FUNDS", amountMode: "FIXED", valueMicros: 1_000_000 }] });

/* ---- Editor ---------------------------------------------------------------------------------------- */

/** In place of a profile id: the common rules, followed by every profile that did not choose otherwise. */
export const COMMON_RULES = "GLOBAL";

function useAutomationOverview(profileId: string | null) {
  const [overview, setOverview] = useState<AutomationOverview | null>(null);
  useEffect(() => {
    if (!profileId) return;
    let alive = true;
    // The runs are a help beside the rules: the editor stays usable without them.
    loadAutomationOverview(profileId).then((value) => alive && setOverview(value)).catch(() => undefined);
    return () => { alive = false; };
  }, [profileId]);
  const retry = async (ruleId: string) => {
    if (!profileId) return;
    await retryAutomation(profileId, ruleId);
    setOverview(await loadAutomationOverview(profileId));
  };
  return { overview, retry };
}

function RuleSentence({ rule }: { rule: ProfileAutomationRuleV2 }) {
  const currency = useContext(CurrencyContext);
  return <small>
  {listOf(rule.conditions.map((condition) => conditionText(condition, currency)), rule.logic === "AND" ? "and" : "or")}
  <Icon name="arrow-right" />
  {rule.actions.map((action) => actionText(action, currency)).join(", ")}
</small>;
}

type RuleChoice = "inherited" | "disabled" | "custom";
const RULE_CHOICES: Array<[RuleChoice, string]> = [["inherited", t("Héritée")], ["disabled", t("Désactivée")], ["custom", t("Personnalisée")]];

/** The common rules seen from one profile: followed, switched off, or replaced by the profile's own version (same id). */
export function InheritedRules(props: {
  profileId: string | null;
  common: ProfileAutomationRuleV2[];
  rules: ProfileAutomationRuleV2[];
  disabled: string[];
  onChange(rules: ProfileAutomationRuleV2[], disabled: string[]): void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const { overview, retry } = useAutomationOverview(props.profileId);
  if (props.common.length === 0) return null;
  const choose = (rule: ProfileAutomationRuleV2, choice: RuleChoice) => {
    const rules = props.rules.filter((item) => item.id !== rule.id);
    const disabled = props.disabled.filter((id) => id !== rule.id);
    if (choice === "custom") { rules.push({ ...structuredClone(rule), enabled: true }); setOpen(rule.id); }
    if (choice === "disabled") disabled.push(rule.id);
    props.onChange(rules, disabled);
  };
  return (
    <section className="auto-editor span-2">
      <header className="auto-editor-head">
        <span>
          <b>{t("Règles communes")}</b>
          <small>{t("Réglées dans « Valeurs par défaut ». Ce profil les suit, sauf choix contraire.")}</small>
        </span>
      </header>
      <ol className="auto-rules">
        {props.common.map((rule) => {
          const own = props.rules.find((item) => item.id === rule.id);
          const choice: RuleChoice = own ? "custom" : props.disabled.includes(rule.id) ? "disabled" : "inherited";
          const status = overview?.rules[rule.id];
          const controls = (
            <span className="auto-choice">
              <span aria-label={t("Règle « {label} » dans ce profil", { label: rule.label })} className="auto-operators wide" role="radiogroup">
                {RULE_CHOICES.map(([value, label]) => (
                  <button aria-checked={choice === value} key={value} onClick={() => value !== choice && choose(rule, value)} role="radio" type="button">{label}</button>
                ))}
              </span>
              {choice !== "inherited" && <button className="default-hint is-reset" data-cursor="select" data-cursor-icon="↻" data-cursor-label={t("Rétablir")} onClick={() => choose(rule, "inherited")} type="button"><Icon name="refresh" />{" "}{t("Rétablir")}</button>}
            </span>
          );
          if (own) return (
            <RuleCard
              controls={controls}
              expanded={open === rule.id}
              key={rule.id}
              onChange={(next) => props.onChange(props.rules.map((item) => (item.id === rule.id ? next : item)), props.disabled)}
              onRetry={() => retry(rule.id)}
              onToggle={() => setOpen(open === rule.id ? null : rule.id)}
              profileId={props.profileId}
              rule={own}
              status={status}
            />
          );
          return (
            <li className={`auto-rule${choice === "inherited" && rule.enabled ? "" : " is-off"}`} key={rule.id}>
              <div className="auto-rule-head">
                <span className="auto-rule-summary is-static">
                  <b>
                    {rule.label || t("Règle sans nom")}
                    {choice === "inherited" && !rule.enabled && <span className="auto-badge">{t("Inactive par défaut")}</span>}
                    {choice === "inherited" && (status?.issues.length ?? 0) > 0 && <span className="auto-badge is-danger">{t("En erreur")}</span>}
                  </b>
                  <RuleSentence rule={rule} />
                </span>
                {controls}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** profileId is null while the profile has never been saved: nothing has run and nothing can be simulated yet. */
export function ProfileAutomationEditor(props: { profileId: string | null; rules: ProfileAutomationRuleV2[]; onChange(rules: ProfileAutomationRuleV2[]): void }) {
  const common = props.profileId === COMMON_RULES;
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { profileId } = props;
  const { overview, retry } = useAutomationOverview(profileId);
  const templates = common ? TEMPLATES.filter((template) => !template.build().actions.some((action) => movesMoney(action.type))) : TEMPLATES;
  const add = (draft: Omit<ProfileAutomationRuleV2, "id" | "enabled">) => {
    // A single editor for every rule: the old simple/advanced split is dropped on new rules.
    const rule: ProfileAutomationRuleV2 = { ...draft, id: browserId("rule"), enabled: true, editorMode: "ADVANCED" };
    props.onChange([...props.rules, rule]);
    setOpen(rule.id);
    setPicking(false);
  };
  const set = (index: number, rule: ProfileAutomationRuleV2) => props.onChange(props.rules.map((item, itemIndex) => (itemIndex === index ? rule : item)));
  const move = (index: number, delta: number) => {
    const next = [...props.rules];
    const [rule] = next.splice(index, 1);
    next.splice(index + delta, 0, rule!);
    props.onChange(next);
  };
  const duplicate = (index: number) => {
    const source = props.rules[index]!;
    const copy: ProfileAutomationRuleV2 = {
      ...source,
      id: browserId("rule"),
      label: `${source.label} (copie)`,
      conditions: source.conditions.map((condition) => ({ ...condition, id: browserId("condition") })),
      actions: source.actions.map((action) => ({ ...action, id: browserId("action") })),
    };
    const next = [...props.rules];
    next.splice(index + 1, 0, copy);
    props.onChange(next);
    setOpen(copy.id);
  };
  const showPicker = picking || props.rules.length === 0;

  return (
    <section className="auto-editor span-2">
      <header className="auto-editor-head">
        <span>
          <b>{common ? t("Règles communes") : props.rules.length === 0 ? t("Aucune règle propre au profil") : tn(props.rules.length, "{count} règle propre au profil || {count} règles propres au profil", { count: props.rules.length })}</b>
          <small>{common ? t("Suivies par tous les profils, sauf ceux qui les désactivent ou les personnalisent. Les versements d’argent se règlent dans chaque profil.") : t("Quand une condition est remplie, les actions s’exécutent dans l’ordre pour chaque compte du profil.")}</small>
        </span>
        {props.rules.length > 0 && (
          <button className={`ds-button ${picking ? "secondary" : "primary"}`} onClick={() => setPicking(!picking)} type="button">
            <Icon name={picking ? "close" : "plus"} />
            {picking ? t("Fermer") : t("Nouvelle règle")}
          </button>
        )}
      </header>
      {showPicker && (
        <div className="auto-templates">
          {templates.map((template) => (
            <button data-cursor="add" key={template.key} onClick={() => add(template.build())} type="button">
              <span className="auto-template-icon"><Icon name={template.icon} /></span>
              <span><b>{template.label}</b><small>{template.description}</small></span>
            </button>
          ))}
          <button className="auto-template-blank" data-cursor="add" onClick={() => add(blankRule(common))} type="button">
            <span className="auto-template-icon"><Icon name="plus" /></span>
            <span><b>{t("Règle vide")}</b><small>{t("Partir de zéro.")}</small></span>
          </button>
        </div>
      )}
      <ol className="auto-rules">
        {props.rules.map((rule, index) => (
          <RuleCard
            canDown={index < props.rules.length - 1}
            canUp={index > 0}
            common={common}
            expanded={open === rule.id}
            key={rule.id}
            onChange={(next) => set(index, next)}
            onDuplicate={() => duplicate(index)}
            onMove={(delta) => move(index, delta)}
            onRemove={() => props.onChange(props.rules.filter((_, itemIndex) => itemIndex !== index))}
            onToggle={() => setOpen(open === rule.id ? null : rule.id)}
            onRetry={() => retry(rule.id)}
            profileId={profileId}
            rule={rule}
            status={overview?.rules[rule.id]}
          />
        ))}
      </ol>
    </section>
  );
}

function RuleCard(props: {
  rule: ProfileAutomationRuleV2;
  expanded: boolean;
  canUp?: boolean;
  canDown?: boolean;
  /** A common rule cannot move money. */
  common?: boolean;
  /** Replaces the order, copy and delete buttons. */
  controls?: ReactNode;
  onToggle(): void;
  onChange(rule: ProfileAutomationRuleV2): void;
  onMove?(delta: number): void;
  onDuplicate?(): void;
  onRemove?(): void;
  onRetry(): Promise<void>;
  profileId: string | null;
  status: RuleStatus | undefined;
}) {
  const { rule } = props;
  const issues = props.status?.issues ?? [];
  const stopped = issues.some((issue) => issue.stopped);
  const ineffective = rule.actions.some((action) => action.type === "RESET_PERIOD_COUNTERS");
  const setConditions = (conditions: ProfileAutomationConditionV2[]) => props.onChange({ ...rule, conditions });
  const setActions = (actions: ProfileAutomationActionV2[]) => props.onChange({ ...rule, actions });
  return (
    <li className={`auto-rule${rule.enabled ? "" : " is-off"}${props.expanded ? " is-open" : ""}`}>
      <div className="auto-rule-head">
        <button
          aria-checked={rule.enabled}
          aria-label={rule.enabled ? t("Désactiver la règle") : t("Activer la règle")}
          className="auto-switch"
          onClick={() => props.onChange({ ...rule, enabled: !rule.enabled })}
          role="switch"
          type="button"
        ><i /></button>
        <button aria-expanded={props.expanded} className="auto-rule-summary" data-cursor="open" onClick={props.onToggle} type="button">
          <b>
            {rule.label || t("Règle sans nom")}
            {issues.length > 0 && <span className="auto-badge is-danger">{stopped ? t("Arrêtée") : t("En erreur")}</span>}
            {ineffective && <span className="auto-badge">{t("Sans effet")}</span>}
          </b>
          <RuleSentence rule={rule} />
        </button>
        {props.controls}
        <span className="auto-rule-tools">
          {!props.controls && <><button aria-label={t("Monter")} className="ds-icon-button" disabled={!props.canUp} onClick={() => props.onMove?.(-1)} type="button"><Icon name="arrow-up" /></button>
          <button aria-label={t("Descendre")} className="ds-icon-button" disabled={!props.canDown} onClick={() => props.onMove?.(1)} type="button"><Icon name="arrow-down" /></button>
          <button aria-label={t("Dupliquer")} className="ds-icon-button" onClick={props.onDuplicate} type="button"><Icon name="copy" /></button>
          <ConfirmButton confirmLabel={t("Supprimer")} icon="trash" iconOnly label={t("Supprimer la règle")} onConfirm={() => props.onRemove?.()} variant="danger" /></>}
          <button aria-label={props.expanded ? t("Replier") : t("Modifier")} className="ds-icon-button" onClick={props.onToggle} type="button"><Icon name={props.expanded ? "chevron-up" : "chevron-down"} /></button>
        </span>
      </div>
      {props.expanded && (
        <div className="auto-rule-body">
          <TextField label={t("Nom de la règle")} onChange={(event) => props.onChange({ ...rule, label: event.target.value })} value={rule.label} />
          <section className="auto-block">
            <h5>{t("Quand")}</h5>
            {rule.conditions.map((condition, index) => (
              <div className="auto-line-wrap" key={condition.id}>
                {index > 0 && (
                  <button className="auto-joiner" onClick={() => props.onChange({ ...rule, logic: rule.logic === "AND" ? "OR" : "AND" })} title={t("Basculer entre « et » et « ou »")} type="button">
                    {rule.logic === "AND" ? t("et") : t("ou")}
                  </button>
                )}
                <ConditionLine
                  condition={condition}
                  onChange={(next) => setConditions(rule.conditions.map((item, itemIndex) => (itemIndex === index ? next : item)))}
                  onRemove={rule.conditions.length > 1 ? () => setConditions(rule.conditions.filter((_, itemIndex) => itemIndex !== index)) : undefined}
                />
              </div>
            ))}
            <button className="auto-add-line" onClick={() => setConditions([...rule.conditions, { id: browserId("condition"), type: "METRIC", metric: "CREDIT_BALANCE_MICROS", operator: "LT", value: 0 }])} type="button">
              <Icon name="plus" />{t("Ajouter une condition")}
            </button>
          </section>
          <section className="auto-block">
            <h5>{t("Alors")}</h5>
            {rule.actions.map((action, index) => (
              <ActionLine
                action={action}
                common={props.common ?? false}
                index={index}
                key={action.id}
                onChange={(next) => setActions(rule.actions.map((item, itemIndex) => (itemIndex === index ? next : item)))}
                onRemove={rule.actions.length > 1 ? () => setActions(rule.actions.filter((_, itemIndex) => itemIndex !== index)) : undefined}
              />
            ))}
            <button className="auto-add-line" onClick={() => setActions([...rule.actions, { id: browserId("action"), type: "SEND_EMAIL", subject: t("Notification"), message: t("Bonjour {{user.name}},") }])} type="button">
              <Icon name="plus" />{t("Ajouter une action")}
            </button>
          </section>
          <p className="auto-hint"><Icon name="clock" />{cadenceHint(rule)}</p>
          {props.profileId && <RuleReport onRetry={props.onRetry} profileId={props.profileId} rule={rule} status={props.status} />}
        </div>
      )}
    </li>
  );
}

type RuleStatus = AutomationOverview["rules"][string];
const people = (count: number) => tn(count, "{count} compte || {count} comptes", { count: count.toLocaleString(intlLocale()) });
const moment = (value: string) => new Date(value).toLocaleString(intlLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const NOTES = { NO_EMAIL: t("pas d’adresse e-mail"), NO_MAIL_SERVICE: t("service d’e-mail inactif"), NO_EFFECT: t("sans effet") } as const;
/** Written for the administrator; anything else keeps the engine's own words. */
const failureText = (error: string) => (/overdraft|insufficient|below|negative/i.test(error) ? t("Le solde ne permet pas ce mouvement.") : error || t("Erreur inconnue"));

/** What the rule did lately, what blocks it, and what it would do now. */
function RuleReport(props: { profileId: string; rule: ProfileAutomationRuleV2; status: RuleStatus | undefined; onRetry(): Promise<void> }) {
  const [simulation, setSimulation] = useState<{ of: string; result: AutomationSimulation } | null>(null);
  const [busy, setBusy] = useState<"simulate" | "retry" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = JSON.stringify([props.rule.logic, props.rule.conditions, props.rule.actions]);
  const run = async (kind: "simulate" | "retry", task: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try { await task(); } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(null); }
  };
  const runs = props.status?.runs ?? [];
  const issues = props.status?.issues ?? [];
  const stopped = issues.filter((issue) => issue.stopped).length;
  // An edited rule makes the previous simulation wrong: it leaves the screen.
  const result = simulation?.of === version ? simulation.result : null;
  return (
    <section className="auto-report">
      {issues.length > 0 && (
        <div className="auto-issue" role="alert">
          <Icon name="alert" />
          <span>
            <b>{stopped ? t("Arrêtée pour {stopped} après 5 échecs", { stopped: people(stopped) }) : t("En échec pour {count}, nouvel essai automatique", { count: people(issues.length) })}</b>
            <small>{issues[0]!.userName} : {failureText(issues[0]!.error)}</small>
          </span>
          <button className="ds-button secondary" disabled={busy !== null} onClick={() => void run("retry", props.onRetry)} type="button"><Icon name="refresh" />{t("Réessayer")}</button>
        </div>
      )}
      <div className="auto-report-head">
        <h5>{t("Dernières exécutions")}</h5>
        <button
          className="ds-button secondary"
          disabled={busy !== null}
          onClick={() => void run("simulate", async () => setSimulation({ of: version, result: await simulateAutomation(props.profileId, props.rule) }))}
          type="button"
        ><Icon name="eye" />{busy === "simulate" ? t("Simulation…") : "Simuler"}</button>
      </div>
      {error && <p className="auto-report-error" role="alert">{error}</p>}
      {result && <SimulationResult event={props.rule.conditions.some((condition) => condition.type === "EVENT")} result={result} />}
      {runs.length === 0 ? <p className="auto-report-empty">{t("Cette règle ne s’est pas encore exécutée.")}</p> : (
        <ul className="auto-runs">
          {runs.map((item, index) => (
            <li className={item.outcome === "FAILED" ? "is-failed" : ""} key={`${item.at}-${index}`}>
              <time dateTime={item.at}>{moment(item.at)}</time>
              <b>{item.userName}</b>
              <span>{item.outcome === "FAILED" ? failureText(item.error ?? "") : item.skipped === "NO_EMAIL" ? t("Exécutée, sans e-mail : pas d’adresse") : t("Exécutée")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SimulationResult(props: { event: boolean; result: AutomationSimulation }) {
  const { result } = props;
  const currency = useContext(CurrencyContext);
  const headline = result.matching === 0
    ? t("La règle ne ferait rien maintenant.")
    : (props.event ? t("Si l’événement se produisait, la règle agirait sur {matching} sur {checked}.", { matching: people(result.matching), checked: result.checked.toLocaleString(intlLocale()) }) : t("La règle agirait maintenant sur {matching} sur {checked}.", { matching: people(result.matching), checked: result.checked.toLocaleString(intlLocale()) }));
  return (
    <div className="auto-simulation" role="status">
      <b>{headline}</b>
      <small>
        {t("Rien n’a été exécuté.{waiting}{accounts}", { waiting: result.waiting > 0 && t(" {waiting} : condition remplie, mais la règle a déjà agi.", { waiting: people(result.waiting) }), accounts: result.accounts > result.checked && t(" Calcul limité aux {checked} premiers comptes sur {accounts}.", { checked: result.checked, accounts: result.accounts }) })}
      </small>
      {result.examples.length > 0 && (
        <ul className="auto-runs">
          {result.examples.map((example, index) => (
            <li className={example.error ? "is-failed" : ""} key={`${example.userName}-${index}`}>
              <b>{example.userName}</b>
              <span>
                {[...example.actions.map((action) => {
                  const text = action.amountMicros !== undefined
                    ? (action.amountMicros > 0 ? t("+{amountMicros}, solde {balanceMicros}", { amountMicros: money(action.amountMicros, currency), balanceMicros: money(action.balanceMicros ?? 0, currency) }) : t("{amountMicros}, solde {balanceMicros}", { amountMicros: money(action.amountMicros, currency), balanceMicros: money(action.balanceMicros ?? 0, currency) }))
                    : action.subject !== undefined ? t("e-mail « {subject} »", { subject: action.subject }) : t("compteurs");
                  return action.note ? `${text} (${NOTES[action.note]})` : text;
                }), ...(example.error ? [failureText(example.error)] : [])].join(" ; ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConditionLine(props: { condition: ProfileAutomationConditionV2; onChange(condition: ProfileAutomationConditionV2): void; onRemove?: (() => void) | undefined }) {
  const { condition } = props;
  const currency = useContext(CurrencyContext);
  const kind = condition.type === "METRIC" ? condition.metric : condition.type;
  const pick = (value: string) =>
    props.onChange(
      value === "RECURRENCE"
        ? { id: condition.id, type: "RECURRENCE", cadence: "MONTHLY" }
        : value === "EVENT"
          ? { id: condition.id, type: "EVENT", event: "UPLOAD_COMPLETED" }
          : { id: condition.id, type: "METRIC", metric: value as ProfileAutomationMetricV2, operator: "GTE", value: 0 },
    );
  return (
    <div className="auto-line">
      <SelectField hideLabel label={t("Condition")} onChange={(event) => pick(event.target.value)} value={kind}>
        <optgroup label={t("Temps")}>
          <option value="RECURRENCE">{t("Calendrier")}</option>
          <option value="EVENT">{t("Événement")}</option>
        </optgroup>
        <optgroup label={t("Seuil")}>
          {Object.entries(METRICS).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
        </optgroup>
      </SelectField>
      {condition.type === "RECURRENCE" && (
        <SelectField hideLabel label={t("Fréquence")} onChange={(event) => props.onChange({ ...condition, cadence: event.target.value as ProfileAutomationCadenceV2 })} value={condition.cadence}>
          {Object.entries(CADENCES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
      )}
      {condition.type === "EVENT" && (
        <SelectField hideLabel label={t("Événement")} onChange={(event) => props.onChange({ ...condition, event: event.target.value as ProfileAutomationEventV2 })} value={condition.event}>
          {Object.entries(EVENTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
      )}
      {condition.type === "METRIC" && (
        <>
          <div aria-label={t("Comparaison")} className="auto-operators" role="radiogroup">
            {(Object.keys(OPERATORS) as ProfileAutomationOperatorV2[]).map((operator) => (
              <button aria-checked={condition.operator === operator} key={operator} onClick={() => props.onChange({ ...condition, operator })} role="radio" type="button">{OPERATORS[operator]}</button>
            ))}
          </div>
          {METRICS[condition.metric].unit === "bytes" ? <SizeField hideLabel key={condition.metric} label={t("Valeur")} min={0} onChange={(value) => props.onChange({ ...condition, value: value ?? 0 })} value={condition.value} /> : <TextField
            hideLabel
            label={t("Valeur")}
            min={0}
            onChange={(event) => props.onChange({ ...condition, value: Math.round(Number(event.target.value) * METRICS[condition.metric].scale) })}
            step={METRICS[condition.metric].step}
            type="number"
            unit={METRICS[condition.metric].unit === "currency" ? currencySign(currency) : METRICS[condition.metric].unit}
            value={condition.value / METRICS[condition.metric].scale}
          />}
        </>
      )}
      {props.onRemove && <button aria-label={t("Retirer la condition")} className="ds-icon-button" onClick={props.onRemove} type="button"><Icon name="close" /></button>}
    </div>
  );
}

function ActionLine(props: { action: ProfileAutomationActionV2; common: boolean; index: number; onChange(action: ProfileAutomationActionV2): void; onRemove?: (() => void) | undefined }) {
  const { action } = props;
  const pick = (type: ProfileAutomationActionV2["type"]) =>
    props.onChange(
      type === "SEND_EMAIL" || type === "SEND_THRESHOLD_ALERT"
        ? { id: action.id, type, subject: "subject" in action ? action.subject : t("Notification"), message: "message" in action ? action.message : t("Bonjour {{user.name}},") }
        : type === "RESET_PERIOD_COUNTERS"
          ? { id: action.id, type }
          : { id: action.id, type, amountMode: "FIXED", valueMicros: "valueMicros" in action ? action.valueMicros : 1_000_000 },
    );
  return (
    <div className="auto-action">
      <div className="auto-line">
        <span className="auto-step">{props.index + 1}</span>
        <SelectField hideLabel label={t("Action")} onChange={(event) => pick(event.target.value as ProfileAutomationActionV2["type"])} value={action.type}>
          {Object.entries(ACTIONS)
            .filter(([value]) => action.type === value || (value !== "RESET_PERIOD_COUNTERS" && !(props.common && movesMoney(value as ProfileAutomationActionV2["type"]))))
            .map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
        </SelectField>
        {(action.type === "GRANT_WALLET_FUNDS" || action.type === "SET_BUDGET_LIMIT") && <AmountInput action={action} onChange={props.onChange} />}
        {props.onRemove && <button aria-label={t("Retirer l’action")} className="ds-icon-button" onClick={props.onRemove} type="button"><Icon name="close" /></button>}
      </div>
      {(action.type === "SEND_EMAIL" || action.type === "SEND_THRESHOLD_ALERT") && <MessageInput action={action} onChange={props.onChange} />}
      {(action.type === "GRANT_WALLET_FUNDS" || action.type === "SET_BUDGET_LIMIT") && action.amountMode === "FORMULA" && <FormulaInput action={action} onChange={props.onChange} />}
    </div>
  );
}

type AmountAction = Extract<ProfileAutomationActionV2, { type: "GRANT_WALLET_FUNDS" | "SET_BUDGET_LIMIT" }>;
function AmountInput(props: { action: AmountAction; onChange(action: ProfileAutomationActionV2): void }) {
  const mode = props.action.amountMode ?? "FIXED";
  const currency = useContext(CurrencyContext);
  return (
    <>
      <div aria-label={t("Mode de calcul")} className="auto-operators wide" role="radiogroup">
        <button aria-checked={mode === "FIXED"} onClick={() => props.onChange({ ...props.action, amountMode: "FIXED" })} role="radio" type="button">{t("Fixe")}</button>
        <button aria-checked={mode === "FORMULA"} onClick={() => props.onChange({ ...props.action, amountMode: "FORMULA", formula: props.action.formula ?? "max(budget.limit - period.customer_charge, 0)" })} role="radio" type="button">{t("Calculé")}</button>
      </div>
      {mode === "FIXED" && (
        <TextField hideLabel label={t("Montant")} min={0} onChange={(event) => props.onChange({ ...props.action, valueMicros: Math.round(Number(event.target.value) * 1_000_000) })} step="0.01" type="number" unit={currencySign(currency)} value={props.action.valueMicros / 1_000_000} />
      )}
    </>
  );
}

/** Inserts a variable at the caret of the last focused field, instead of making the admin type it. */
function useInsertion<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, commit: (next: string) => void) {
  const ref = useRef<T | null>(null);
  const insert = (token: string) => {
    const element = ref.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    commit(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return { ref, insert };
}

function FormulaInput(props: { action: AmountAction; onChange(action: ProfileAutomationActionV2): void }) {
  const formula = props.action.formula ?? "";
  const { ref, insert } = useInsertion<HTMLInputElement>(formula, (next) => props.onChange({ ...props.action, formula: next }));
  return (
    <div className="auto-detail">
      <label className="auto-code">
        <span>{t("Formule")}</span>
        <input onChange={(event) => props.onChange({ ...props.action, formula: event.target.value })} ref={ref} spellCheck={false} value={formula} />
      </label>
      <div className="auto-chips">
        <button className="is-preset" onClick={() => props.onChange({ ...props.action, formula: "max(budget.limit - period.customer_charge, 0)" })} type="button">{t("Compléter jusqu’au budget")}</button>
        <button className="is-preset" onClick={() => props.onChange({ ...props.action, formula: "min(wallet.balance * 10%, 10) + 10" })} type="button">{t("10 % du solde (max 10) + 10")}</button>
        {NUMERIC_VARIABLES.map((variable) => <button key={variable} onClick={() => insert(variable)} type="button">{variable}</button>)}
      </div>
      <small className="auto-help">{t("Opérateurs + − × ÷ %, parenthèses ; fonctions min, max, round, floor, ceil, abs.")}</small>
    </div>
  );
}

function MessageInput(props: { action: Extract<ProfileAutomationActionV2, { type: "SEND_EMAIL" | "SEND_THRESHOLD_ALERT" }>; onChange(action: ProfileAutomationActionV2): void }) {
  const [target, setTarget] = useState<"subject" | "message">("message");
  const subject = useInsertion<HTMLInputElement>(props.action.subject, (next) => props.onChange({ ...props.action, subject: next }));
  const message = useInsertion<HTMLTextAreaElement>(props.action.message, (next) => props.onChange({ ...props.action, message: next }));
  return (
    <div className="auto-detail">
      <label className="auto-code plain">
        <span>{t("Objet")}</span>
        <input onChange={(event) => props.onChange({ ...props.action, subject: event.target.value })} onFocus={() => setTarget("subject")} ref={subject.ref} value={props.action.subject} />
      </label>
      <label className="auto-code plain">
        <span>{t("Message")}</span>
        <textarea onChange={(event) => props.onChange({ ...props.action, message: event.target.value })} onFocus={() => setTarget("message")} ref={message.ref} rows={3} value={props.action.message} />
      </label>
      <div className="auto-chips">
        {TEXT_VARIABLES.map((variable) => (
          <button key={variable} onClick={() => (target === "subject" ? subject : message).insert(variable)} onMouseDown={(event) => event.preventDefault()} type="button">
            {variable.replace(/[{}]/g, "")}
          </button>
        ))}
      </div>
    </div>
  );
}
