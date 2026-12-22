/**
 * Profile automation rules. A run is decided once, written down with its key, then carried out: every payment and
 * every e-mail is identified by that key, so a retry after a failure or a restart completes the run without repeating it.
 */
import { t } from "./language.js";
import { createHash } from "node:crypto";
import {
  V2DomainError,
  type AccountTypeV2,
  type AuditEventV2,
  type NotificationJobV2,
  type ProfileAutomationConditionV2,
  type ProfileAutomationEventV2,
  type ProfileAutomationRuleV2,
  type UserV2,
} from "@s3aled/domain";
import {
  adjustCredits,
  getEffectiveContext,
  getSettings,
  getUser,
  RECORD,
  writeAudit,
  type V2Context,
} from "./core.js";
import { COMMON_RULES_SCOPE, effectiveAutomationRules, inheritsRule } from "./automation-defaults.js";
import { saveAutomationEvent, type AutomationEventRecord } from "./automation-events.js";
import {
  evaluateAutomationExpression,
  renderAutomationVariables,
  type AutomationVariables,
} from "./automation-expression.js";
import { mailReady } from "./notifications.js";

export { emitProfileAutomationEvent } from "./automation-events.js";

/** A rule failing this many times in a row for an account waits for the administrator. */
export const MAX_AUTOMATION_ATTEMPTS = 5;
const RUNS_PER_RULE = 5;
const SIMULATED_ACCOUNTS = 500;

type Rule = ProfileAutomationRuleV2;
type Action = Rule["actions"][number];
type Outcome = "EXECUTED" | "IDLE" | "FAILED" | "STOPPED";

interface AutomationState {
  id: string;
  userId: string;
  profileId: string;
  ruleId: string;
  /** What the rule was when this state was written: an edited rule gets a fresh start after failures. */
  ruleVersion?: string;
  lastMatched: boolean;
  triggerCount: number;
  recurrenceKeys: Record<string, string>;
  /** A run decided but not finished. It is completed as such, even if the conditions no longer hold. */
  pending?: { key: string; recurrenceKeys: Record<string, string> };
  failures?: number;
  lastError?: string;
  failedAt?: string;
  lastExecutedAt?: string;
  updatedAt: string;
}

const ruleVersion = (rule: Rule) =>
  createHash("sha256").update(JSON.stringify([rule.logic, rule.conditions, rule.actions])).digest("hex").slice(0, 16);
const stateIdOf = (profileId: string, ruleId: string, userId: string) => `${profileId}:${ruleId}:${userId}`;
const listensTo = (rule: Rule, event: ProfileAutomationEventV2) => rule.conditions.some((condition) => condition.type === "EVENT" && condition.event === event);
const isEventRule = (rule: Rule) => rule.conditions.some((condition) => condition.type === "EVENT");

let running: { context: V2Context["repository"]; result: Promise<AutomationRunSummary> } | undefined;
export interface AutomationRunSummary { evaluated: number; executed: number; failed: number; stopped: number }

/** Two maintenance runs at the same time share one pass. */
export function runProfileAutomations(context: V2Context): Promise<AutomationRunSummary> {
  if (running?.context === context.repository) return running.result;
  const result = runOnce(context).finally(() => { if (running?.result === result) running = undefined; });
  running = { context: context.repository, result };
  return result;
}

async function runOnce(context: V2Context): Promise<AutomationRunSummary> {
  const profiles = new Map((await context.repository.listRecords<AccountTypeV2>(RECORD.accountType)).map((record) => [record.data.id, record.data]));
  const users = new Map((await context.repository.listRecords<UserV2>(RECORD.user, { status: "ACTIVE" })).map((record) => [record.data.id, record.data]));
  const { defaultAutomationRules } = await getSettings(context);
  const summary: AutomationRunSummary = { evaluated: 0, executed: 0, failed: 0, stopped: 0 };
  // One failure per rule and account in a pass: a burst of events must not use up all the attempts at once.
  const failedNow = new Set<string>();

  const attempt = async (profile: AccountTypeV2, user: UserV2, rule: Rule, event?: AutomationEventRecord): Promise<Outcome> => {
    const id = stateIdOf(profile.id, rule.id, user.id);
    if (failedNow.has(id)) return "FAILED";
    summary.evaluated += 1;
    const outcome = await runRule(context, profile, user, rule, event);
    if (outcome === "EXECUTED") summary.executed += 1;
    if (outcome === "FAILED") { summary.failed += 1; failedNow.add(id); }
    if (outcome === "STOPPED") summary.stopped += 1;
    return outcome;
  };

  // Oldest first, and before periodic rules. An event leaves the queue once every rule listening to it is done with it.
  for (const { data: event } of await context.repository.listRecords<AutomationEventRecord>(RECORD.profileAutomationEvent, { status: "PENDING", newestFirst: false })) {
    const user = users.get(event.userId);
    const profile = user && profiles.get(user.accountTypeId);
    const rules = profile?.enabled ? effectiveAutomationRules(defaultAutomationRules, profile).filter((rule) => rule.enabled && listensTo(rule, event.event)) : [];
    const done = new Set(event.doneRuleIds ?? []);
    for (const rule of rules) {
      if (done.has(rule.id)) continue;
      const outcome = await attempt(profile!, user!, rule, event);
      if (outcome === "FAILED" || outcome === "STOPPED") continue;
      done.add(rule.id);
      await saveAutomationEvent(context, { ...event, doneRuleIds: [...done] });
    }
    if (rules.every((rule) => done.has(rule.id))) await context.repository.deleteRecord(RECORD.profileAutomationEvent, event.id);
  }

  for (const user of users.values()) {
    const profile = profiles.get(user.accountTypeId);
    if (!profile?.enabled) continue;
    for (const rule of effectiveAutomationRules(defaultAutomationRules, profile)) if (rule.enabled && !isEventRule(rule)) await attempt(profile, user, rule);
  }
  return summary;
}

async function runRule(context: V2Context, profile: AccountTypeV2, user: UserV2, rule: Rule, event?: AutomationEventRecord): Promise<Outcome> {
  const id = stateIdOf(profile.id, rule.id, user.id);
  const stored = (await context.repository.getRecord<AutomationState>(RECORD.profileAutomation, id))?.data;
  const version = ruleVersion(rule);
  let state: AutomationState = stored ?? { id, userId: user.id, profileId: profile.id, ruleId: rule.id, lastMatched: false, triggerCount: 0, recurrenceKeys: {}, updatedAt: "" };
  if (state.ruleVersion !== version) state = { ...settled(state), ruleVersion: version };
  if ((state.failures ?? 0) >= MAX_AUTOMATION_ATTEMPTS) return "STOPPED";
  const save = async (next: AutomationState) => {
    state = { ...next, updatedAt: context.now().toISOString() };
    await putState(context, state);
  };
  try {
    const decision = await decide(context, user, rule, state, event);
    if (!decision.run) {
      await save({ ...withoutFailure(state), lastMatched: decision.matched });
      return "IDLE";
    }
    await save({ ...state, pending: decision.run });
    const skipped = await carryOut(context, user, rule, `profile-automation:${id}:${decision.run.key}`);
    await save({
      ...settled(state),
      lastMatched: true,
      triggerCount: state.triggerCount + 1,
      recurrenceKeys: { ...state.recurrenceKeys, ...decision.run.recurrenceKeys },
      lastExecutedAt: context.now().toISOString(),
    });
    await writeAudit(context, "SYSTEM", "profile_automation.executed", "user", user.id, {
      profileId: profile.id, ruleId: rule.id, actions: rule.actions.map((action) => action.type), ...(skipped ? { skipped } : {}),
    });
    return "EXECUTED";
  } catch (error) {
    const failures = (state.failures ?? 0) + 1;
    const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown automation error";
    await save({ ...state, failures, lastError: message, failedAt: context.now().toISOString() });
    await writeAudit(context, "SYSTEM", "profile_automation.failed", "user", user.id, {
      profileId: profile.id, ruleId: rule.id, error: message, attempt: failures, stopped: failures >= MAX_AUTOMATION_ATTEMPTS,
    });
    return "FAILED";
  }
}

function withoutFailure(state: AutomationState): AutomationState {
  const { failures: _failures, lastError: _lastError, failedAt: _failedAt, ...clean } = state;
  return clean;
}

/** Neither a failure nor a run left to finish. */
function settled(state: AutomationState): AutomationState {
  const { pending: _pending, ...rest } = withoutFailure(state);
  return rest;
}

/** Whether the rule must run now, and under which key. Reads only: the simulation uses it too. */
async function decide(context: V2Context, user: UserV2, rule: Rule, state: AutomationState | undefined, event?: Pick<AutomationEventRecord, "id" | "event">) {
  if (state?.pending) return { matched: true, run: state.pending };
  const effective = await getEffectiveContext(context, user);
  // Counted only when a rule reads it, so plain rules stay cheap.
  const activeTransfers = rule.conditions.some((condition) => condition.type === "METRIC" && condition.metric === "ACTIVE_TRANSFERS")
    ? (await context.repository.listRecords(RECORD.transfer, { ownerId: user.id, status: "ACTIVE" })).length
    : 0;
  const results = rule.conditions.map((condition) =>
    evaluateCondition(condition, user, { storageQuotaBytes: effective.storageQuotaBytes, activeTransfers }, context.now(), state, event?.event));
  const matched = rule.logic === "AND" ? results.every((item) => item.matched) : results.some((item) => item.matched);
  const periods = results.filter((item) => item.recurrenceKey !== undefined);
  const due = periods.filter((item) => item.due);
  const mustRun = matched && (event ? true : periods.length ? due.length > 0 : !state?.lastMatched);
  if (!mustRun) return { matched, run: undefined };
  const key = event
    ? `event-${event.id}`
    : due.length
      ? `period-${due.map((item) => `${item.conditionId}-${item.recurrenceKey}`).join("+")}`
      : `threshold-${(state?.triggerCount ?? 0) + 1}`;
  return { matched, run: { key, recurrenceKeys: Object.fromEntries(due.map((item) => [item.conditionId, item.recurrenceKey!])) } };
}

/** Returns why something was left out, if anything was. */
async function carryOut(context: V2Context, user: UserV2, rule: Rule, runKey: string): Promise<"NO_EMAIL" | undefined> {
  let skipped: "NO_EMAIL" | undefined;
  for (const action of rule.actions) {
    const key = `${runKey}:${action.id}`;
    const fresh = await getUser(context, user.id);
    if (action.type === "GRANT_WALLET_FUNDS") {
      const amount = await actionAmount(context, fresh, action);
      if (amount > 0) await adjustCredits(context, "SYSTEM", user.id, amount, `Allocation portefeuille : ${rule.label}`, key);
    } else if (action.type === "SET_BUDGET_LIMIT") {
      const target = await actionAmount(context, fresh, action);
      if (target !== fresh.creditBalanceMicros) await adjustCredits(context, "SYSTEM", user.id, 0, t("Solde ramené : {label}", { label: rule.label }), key, target);
    } else if (action.type === "SEND_EMAIL" || action.type === "SEND_THRESHOLD_ALERT") {
      if (!fresh.email) { skipped = "NO_EMAIL"; continue; }
      const variables = await variablesOf(context, fresh);
      await queueAutomationEmail(context, fresh, rule, renderAutomationVariables(action.subject, variables), renderAutomationVariables(action.message, variables), key);
    }
    // RESET_PERIOD_COUNTERS: kept so former rules still load. No period counter exists, it does nothing.
  }
  return skipped;
}

async function variablesOf(context: V2Context, user: UserV2): Promise<AutomationVariables> {
  const effective = await getEffectiveContext(context, user);
  return automationVariables(user, effective.storageQuotaBytes, effective.monthlyCreditLimitMicros);
}

/** The amount to add, or the balance to reach. A balance is never brought below what running sends have reserved. */
async function actionAmount(context: V2Context, user: UserV2, action: Extract<Action, { type: "GRANT_WALLET_FUNDS" | "SET_BUDGET_LIMIT" }>): Promise<number> {
  const amount = automationAmountMicros(action, await variablesOf(context, user));
  return action.type === "SET_BUDGET_LIMIT" ? Math.max(amount, user.creditReservedMicros) : amount;
}

/* ---- What the administrator sees ------------------------------------------------------------------- */

export interface AutomationRunView { at: string; userName: string; outcome: "EXECUTED" | "FAILED"; error?: string; skipped?: string }
export interface AutomationIssueView { userId: string; userName: string; error: string; failures: number; stopped: boolean }

/** One profile with everything that applies to it, or the common rules with the profiles that follow them. */
async function ruleScope(context: V2Context, id: string): Promise<{ rules: Rule[]; covers(profileId: string | undefined, ruleId: string): boolean }> {
  const { defaultAutomationRules } = await getSettings(context);
  if (id !== COMMON_RULES_SCOPE) {
    const rules = effectiveAutomationRules(defaultAutomationRules, await requireProfile(context, id));
    return { rules, covers: (profileId) => profileId === id };
  }
  const profiles = new Map((await context.repository.listRecords<AccountTypeV2>(RECORD.accountType)).map((record) => [record.data.id, record.data]));
  return {
    rules: defaultAutomationRules,
    covers: (profileId, ruleId) => {
      const profile = profileId ? profiles.get(profileId) : undefined;
      return Boolean(profile?.enabled && inheritsRule(profile, ruleId));
    },
  };
}

/** Latest runs and current failures of each rule of a scope. */
export async function automationOverview(context: V2Context, profileId: string) {
  const scope = await ruleScope(context, profileId);
  const names = new Map((await context.repository.listRecords<UserV2>(RECORD.user)).map((record) => [record.data.id, record.data.displayName]));
  const nameOf = (id: string | undefined) => (id && names.get(id)) || t("Compte supprimé");
  const rules: Record<string, { runs: AutomationRunView[]; issues: AutomationIssueView[] }> =
    Object.fromEntries(scope.rules.map((rule) => [rule.id, { runs: [], issues: [] }]));
  for (const { data } of await context.repository.listRecords<AuditEventV2>(RECORD.audit, { status: ["profile_automation.executed", "profile_automation.failed"], limit: 5_000 })) {
    const metadata = data.metadata as { profileId?: string; ruleId?: string; error?: string; skipped?: string };
    const entry = metadata.ruleId && scope.covers(metadata.profileId, metadata.ruleId) ? rules[metadata.ruleId] : undefined;
    if (!entry || entry.runs.length >= RUNS_PER_RULE) continue;
    entry.runs.push({
      at: data.createdAt, userName: nameOf(data.targetId), outcome: data.action === "profile_automation.executed" ? "EXECUTED" : "FAILED",
      ...(metadata.error ? { error: metadata.error } : {}), ...(metadata.skipped ? { skipped: metadata.skipped } : {}),
    });
  }
  const versions = new Map(scope.rules.map((rule) => [rule.id, ruleVersion(rule)]));
  for (const { data } of await context.repository.listRecords<AutomationState>(RECORD.profileAutomation)) {
    if (!data.failures || !scope.covers(data.profileId, data.ruleId) || versions.get(data.ruleId) !== data.ruleVersion || !names.has(data.userId)) continue;
    rules[data.ruleId]?.issues.push({ userId: data.userId, userName: nameOf(data.userId), error: data.lastError ?? "", failures: data.failures, stopped: data.failures >= MAX_AUTOMATION_ATTEMPTS });
  }
  return { rules };
}

/** Lets a stopped rule try again, where it left off. */
export async function retryAutomationRule(context: V2Context, actorId: string, profileId: string, ruleId: string): Promise<number> {
  const scope = await ruleScope(context, profileId);
  let resumed = 0;
  for (const { data } of await context.repository.listRecords<AutomationState>(RECORD.profileAutomation)) {
    if (data.ruleId !== ruleId || !data.failures || !scope.covers(data.profileId, ruleId)) continue;
    await putState(context, { ...withoutFailure(data), updatedAt: context.now().toISOString() });
    resumed += 1;
  }
  await writeAudit(context, actorId, "profile_automation.retry", "account_type", profileId, { ruleId, accounts: resumed });
  return resumed;
}

export interface AutomationSimulation {
  accounts: number;
  checked: number;
  matching: number;
  /** Accounts whose conditions hold but where the rule has already run for this period or this crossing. */
  waiting: number;
  examples: Array<{ userName: string; actions: Array<{ type: Action["type"]; amountMicros?: number; balanceMicros?: number; subject?: string; note?: "NO_EMAIL" | "NO_MAIL_SERVICE" | "NO_EFFECT" }>; error?: string }>;
}

/** What a rule, saved or not, would do right now. Writes nothing. An event rule is shown as if its event had just happened. */
export async function simulateAutomationRule(context: V2Context, profileId: string, rule: Rule): Promise<AutomationSimulation> {
  const scope = await ruleScope(context, profileId);
  const canMail = mailReady(await getSettings(context));
  const users = (await context.repository.listRecords<UserV2>(RECORD.user, { status: "ACTIVE" })).map((record) => record.data).filter((user) => scope.covers(user.accountTypeId, rule.id));
  const result: AutomationSimulation = { accounts: users.length, checked: Math.min(users.length, SIMULATED_ACCOUNTS), matching: 0, waiting: 0, examples: [] };
  const eventCondition = rule.conditions.find((condition) => condition.type === "EVENT");
  for (const user of users.slice(0, SIMULATED_ACCOUNTS)) {
    const stored = (await context.repository.getRecord<AutomationState>(RECORD.profileAutomation, stateIdOf(user.accountTypeId, rule.id, user.id)))?.data;
    const decision = await decide(context, user, rule, stored && settled(stored), eventCondition ? { id: "simulation", event: eventCondition.event } : undefined);
    if (!decision.run) { if (decision.matched) result.waiting += 1; continue; }
    result.matching += 1;
    if (result.examples.length >= 10) continue;
    const example: AutomationSimulation["examples"][number] = { userName: user.displayName, actions: [] };
    result.examples.push(example);
    // Each action sees the balance left by the previous one, as in a real run.
    let current = user;
    try {
      for (const action of rule.actions) {
        if (action.type === "GRANT_WALLET_FUNDS" || action.type === "SET_BUDGET_LIMIT") {
          const amount = await actionAmount(context, current, action);
          const balance = action.type === "SET_BUDGET_LIMIT" ? amount : current.creditBalanceMicros + amount;
          example.actions.push({ type: action.type, amountMicros: balance - current.creditBalanceMicros, balanceMicros: balance });
          current = { ...current, creditBalanceMicros: balance };
        } else if (action.type === "RESET_PERIOD_COUNTERS") example.actions.push({ type: action.type, note: "NO_EFFECT" });
        else example.actions.push({
          type: action.type, subject: renderAutomationVariables(action.subject, await variablesOf(context, current)),
          ...(!user.email ? { note: "NO_EMAIL" as const } : !canMail ? { note: "NO_MAIL_SERVICE" as const } : {}),
        });
      }
    } catch (error) {
      example.error = error instanceof Error ? error.message : "Unknown automation error";
    }
  }
  return result;
}

async function requireProfile(context: V2Context, id: string): Promise<AccountTypeV2> {
  const profile = (await context.repository.getRecord<AccountTypeV2>(RECORD.accountType, id))?.data;
  if (!profile) throw new V2DomainError("ACCOUNT_TYPE_NOT_FOUND", "Account type not found", 404);
  return profile;
}

/* ---- Conditions, amounts, records ------------------------------------------------------------------ */

function automationVariables(
  user: UserV2,
  storageQuotaBytes: number,
  monthlyCreditLimitMicros: number | null,
): AutomationVariables {
  const walletBalance = user.creditBalanceMicros / 1_000_000;
  const walletHeld = user.creditReservedMicros / 1_000_000;
  const walletAvailable = Math.max(0, walletBalance - walletHeld);
  const budgetLimit = (monthlyCreditLimitMicros ?? 0) / 1_000_000;
  return {
    "user.name": user.displayName,
    "user.username": user.username,
    "user.email": user.email ?? "",
    // V2 wallet namespace
    "wallet.balance": walletBalance,
    "wallet.held": walletHeld,
    "wallet.available": walletAvailable,
    // V2 period namespace (customer_charge not yet tracked separately; use held as proxy)
    "period.customer_charge": walletHeld,
    // V2 budget namespace
    "budget.limit": budgetLimit,
    "budget.remaining": Math.max(0, budgetLimit - walletHeld),
    // Storage
    "storage.used_gib": user.storageUsedBytes / 1024 ** 3,
    "storage.quota_gib": storageQuotaBytes / 1024 ** 3,
    "storage.percent":
      storageQuotaBytes > 0
        ? (user.storageUsedBytes / storageQuotaBytes) * 100
        : 0,
  };
}

function automationAmountMicros(
  action: Extract<
    ProfileAutomationRuleV2["actions"][number],
    { type: "GRANT_WALLET_FUNDS" | "SET_BUDGET_LIMIT" }
  >,
  variables: AutomationVariables,
) {
  const credits =
    action.amountMode === "FORMULA"
      ? evaluateAutomationExpression(action.formula ?? "0", variables)
      : action.valueMicros / 1_000_000;
  if (credits < 0 || credits > Number.MAX_SAFE_INTEGER / 1_000_000)
    throw new Error("Automation amount is outside the allowed range");
  return Math.round(credits * 1_000_000);
}

function evaluateCondition(
  condition: ProfileAutomationConditionV2,
  user: UserV2,
  measures: { storageQuotaBytes: number; activeTransfers: number },
  now: Date,
  state?: AutomationState,
  event?: ProfileAutomationEventV2,
) {
  if (condition.type === "EVENT") {
    return {
      conditionId: condition.id,
      recurrenceKey: undefined,
      due: Boolean(event && event === condition.event),
      matched: Boolean(event && event === condition.event),
    };
  }
  if (condition.type === "RECURRENCE") {
    const recurrenceKey = periodKey(condition.cadence, now);
    return {
      conditionId: condition.id,
      recurrenceKey,
      due: state?.recurrenceKeys[condition.id] !== recurrenceKey,
      matched: true,
    };
  }
  const actuals: Record<ProfileAutomationConditionV2 extends infer C ? C extends { metric: infer M } ? M & string : never : never, number> = {
    CREDIT_BALANCE_MICROS: user.creditBalanceMicros,
    CREDIT_RESERVED_MICROS: user.creditReservedMicros,
    STORAGE_USED_BYTES: user.storageUsedBytes,
    STORAGE_USAGE_PERCENT: measures.storageQuotaBytes > 0 ? (user.storageUsedBytes / measures.storageQuotaBytes) * 100 : 0,
    STORAGE_RESERVED_BYTES: user.storageReservedBytes ?? 0,
    ACTIVE_TRANSFERS: measures.activeTransfers,
  };
  const actual = actuals[condition.metric];
  return {
    conditionId: condition.id,
    recurrenceKey: undefined,
    due: false,
    matched: compare(actual, condition.operator, condition.value),
  };
}

function compare(
  actual: number,
  operator: "LT" | "LTE" | "EQ" | "GTE" | "GT",
  expected: number,
) {
  if (operator === "LT") return actual < expected;
  if (operator === "LTE") return actual <= expected;
  if (operator === "EQ") return actual === expected;
  if (operator === "GTE") return actual >= expected;
  return actual > expected;
}

function periodKey(
  cadence:
    "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL",
  now: Date,
) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  if (cadence === "DAILY") return now.toISOString().slice(0, 10);
  if (cadence === "WEEKLY") {
    const first = new Date(Date.UTC(year, 0, 1));
    const week = Math.ceil(
      ((now.getTime() - first.getTime()) / 86_400_000 + first.getUTCDay() + 1) /
        7,
    );
    return `${year}-W${String(week).padStart(2, "0")}`;
  }
  if (cadence === "MONTHLY")
    return `${year}-${String(month + 1).padStart(2, "0")}`;
  if (cadence === "QUARTERLY") return `${year}-Q${Math.floor(month / 3) + 1}`;
  if (cadence === "SEMIANNUAL") return `${year}-S${Math.floor(month / 6) + 1}`;
  return String(year);
}

async function queueAutomationEmail(context: V2Context, user: UserV2, rule: Rule, subject: string, message: string, key: string) {
  // The identifier is the run's: queued once, whatever the number of tries.
  const id = `ntf_${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
  if (!user.email || (await context.repository.getRecord(RECORD.notification, id))) return;
  const now = context.now().toISOString();
  const job: NotificationJobV2 = {
    id,
    kind: "PROFILE_AUTOMATION",
    recipient: user.email,
    language: user.preferences.locale,
    payload: { displayName: user.displayName, subject, message, ruleLabel: rule.label },
    state: "PENDING",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  await context.repository.putRecord(RECORD.notification, job.id, job, { ownerId: user.id, status: job.state, createdAt: now, updatedAt: now });
}

async function putState(context: V2Context, state: AutomationState) {
  await context.repository.putRecord(RECORD.profileAutomation, state.id, state, {
    ownerId: state.userId,
    status: state.failures ? "FAILED" : state.lastMatched ? "MATCHED" : "IDLE",
    createdAt: state.updatedAt,
    updatedAt: state.updatedAt,
  });
}
