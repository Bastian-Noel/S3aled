import { mark } from "./language.js";
import type { AccountTypeV2, ProfileAutomationRuleV2 } from "@s3aled/domain";

/** In the automation routes, stands for the common rules instead of one profile. */
export const COMMON_RULES_SCOPE = "GLOBAL";

/** Proposed to every installation, all switched off. None of them moves money. */
export const DEFAULT_AUTOMATION_RULES: ProfileAutomationRuleV2[] = [
  {
    id: "common-storage-quota", label: mark("Alerte de quota à 80 %"), enabled: false, logic: "AND", editorMode: "ADVANCED",
    conditions: [{ id: "quota", type: "METRIC", metric: "STORAGE_USAGE_PERCENT", operator: "GTE", value: 80 }],
    actions: [{ id: "mail", type: "SEND_THRESHOLD_ALERT", subject: mark("Votre espace est rempli à {{storage.percent}} %"), message: mark("Bonjour {{user.name}}, votre espace utilise {{storage.used_gib}} Gio, soit {{storage.percent}} % de votre quota. Supprimez d’anciens partages pour libérer de la place.") }],
  },
  {
    id: "common-low-balance", label: mark("Alerte de solde bas"), enabled: false, logic: "AND", editorMode: "ADVANCED",
    conditions: [{ id: "balance", type: "METRIC", metric: "CREDIT_BALANCE_MICROS", operator: "LTE", value: 5_000_000 }],
    actions: [{ id: "mail", type: "SEND_THRESHOLD_ALERT", subject: mark("Votre solde est bas"), message: mark("Bonjour {{user.name}}, votre solde disponible est de {{wallet.available}}. Pensez à demander des crédits avant votre prochain envoi.") }],
  },
  {
    id: "common-welcome", label: mark("E-mail de bienvenue"), enabled: false, logic: "AND", editorMode: "ADVANCED",
    conditions: [{ id: "created", type: "EVENT", event: "USER_CREATED" }],
    actions: [{ id: "mail", type: "SEND_EMAIL", subject: mark("Bienvenue {{user.name}}"), message: mark("Bonjour {{user.name}}, votre compte {{user.username}} est prêt. Vous pouvez envoyer vos premiers fichiers dès maintenant.") }],
  },
];

type ProfileRules = Pick<AccountTypeV2, "automationRules" | "disabledDefaultRuleIds">;

/** A profile follows a common rule unless it switched it off or keeps its own version, stored under the same id. */
export const inheritsRule = (profile: ProfileRules, ruleId: string): boolean =>
  !(profile.disabledDefaultRuleIds ?? []).includes(ruleId) && !(profile.automationRules ?? []).some((rule) => rule.id === ruleId);

/** Everything that applies to a profile: common rules it follows, then its own. */
export const effectiveAutomationRules = (common: ProfileAutomationRuleV2[] | undefined, profile: ProfileRules): ProfileAutomationRuleV2[] =>
  [...(common ?? []).filter((rule) => inheritsRule(profile, rule.id)), ...(profile.automationRules ?? [])];
