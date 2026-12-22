import { describe, expect, it, vi } from "vitest";
import { loadServerConfig } from "@s3aled/config";
import { InMemoryV2Repository } from "@s3aled/db";
import type { AccountTypeV2, NotificationJobV2, ObjectStoragePort, ProfileAutomationRuleV2 } from "@s3aled/domain";
import { adjustCredits, createUser, getUser, initializeV2, RECORD, updatePassword, type V2Context } from "./core.js";
import { emitProfileAutomationEvent } from "./automation-events.js";
import { updateAppSettings } from "./settings.js";
import { automationOverview, retryAutomationRule, runProfileAutomations, simulateAutomationRule } from "./profile-automations.js";

const PASSWORD = "correct horse battery staple";
const grant = { id: "grant", type: "GRANT_WALLET_FUNDS", valueMicros: 1_000 } as const;
const mail = { id: "mail", type: "SEND_EMAIL", subject: "Bonjour {{user.name}}", message: "Solde {{wallet.balance}}" } as const;
const daily = { id: "daily", type: "RECURRENCE", cadence: "DAILY" } as const;
const on = (event: "USER_CREATED" | "CREDIT_ADJUSTED" | "PASSWORD_CHANGED" | "UPLOAD_COMPLETED") => ({ id: event, type: "EVENT", event }) as const;
const rule = (id: string, conditions: ProfileAutomationRuleV2["conditions"], actions: ProfileAutomationRuleV2["actions"], logic: "AND" | "OR" = "AND"): ProfileAutomationRuleV2 =>
  ({ id, label: id, enabled: true, logic, conditions, actions });

async function setup(...rules: ProfileAutomationRuleV2[]) {
  const repository = new InMemoryV2Repository();
  let now = new Date("2026-12-22T10:00:00Z");
  const context: V2Context = {
    config: loadServerConfig({ NODE_ENV: "test", SESSION_SECRET: "test-session-secret-long-enough", TOKEN_PEPPER: "test-token-pepper-long-enough" }),
    repository,
    storage: {} as ObjectStoragePort,
    now: () => now,
  };
  await initializeV2(context);
  const setRules = async (next: ProfileAutomationRuleV2[]) => {
    const profile = (await repository.getRecord<AccountTypeV2>(RECORD.accountType, "STANDARD"))!.data;
    await repository.putRecord(RECORD.accountType, "STANDARD", { ...profile, automationRules: next }, { status: "ACTIVE" });
  };
  await setRules(rules);
  const member = (name: string, actor = "SYSTEM") =>
    createUser(context, actor, { username: name, displayName: name, email: `${name}@example.com`, password: PASSWORD, accountTypeId: "STANDARD", role: "USER", initialCreditMicros: 0, accountExpiresAt: null });
  const { id } = await member("member");
  return {
    context, repository, setRules, member, id,
    run: () => runProfileAutomations(context),
    advance: (hours: number) => { now = new Date(now.getTime() + hours * 3_600_000); },
    balance: async () => (await getUser(context, id)).creditBalanceMicros,
    mails: async () => (await repository.listRecords<NotificationJobV2>(RECORD.notification)).map((record) => record.data).filter((job) => job.kind === "PROFILE_AUTOMATION"),
    events: async () => (await repository.listRecords(RECORD.profileAutomationEvent)).length,
  };
}

describe("profile automations", () => {
  it("reacts to an administrator's credit adjustment, never to its own payment", async () => {
    const test = await setup(rule("bonus", [on("CREDIT_ADJUSTED")], [grant]));
    await adjustCredits(test.context, "usr_admin", test.id, 5_000, "Cadeau", "gift");
    // The same request sent again is not a second adjustment.
    await adjustCredits(test.context, "usr_admin", test.id, 5_000, "Cadeau", "gift");
    expect(await test.events()).toBe(1);
    expect(await test.run()).toMatchObject({ executed: 1 });
    expect(await test.balance()).toBe(6_000);
    expect(await test.run()).toMatchObject({ executed: 0 });
    expect(await test.balance()).toBe(6_000);
    expect(await test.events()).toBe(0);
  });

  it("reacts to a created account and to a changed password, and to nothing else", async () => {
    const test = await setup(rule("welcome", [on("USER_CREATED")], [mail]), rule("password", [on("PASSWORD_CHANGED")], [mail]), rule("upload", [on("UPLOAD_COMPLETED"), on("USER_CREATED")], [mail], "AND"));
    await test.member("newcomer", "usr_admin");
    await test.run();
    expect((await test.mails()).map((job) => [job.recipient, job.payload.ruleLabel])).toEqual([["newcomer@example.com", "welcome"]]);
    await updatePassword(test.context, await getUser(test.context, test.id), PASSWORD, "another horse battery staple");
    await test.run();
    expect((await test.mails()).map((job) => job.payload.ruleLabel).sort()).toEqual(["password", "welcome"]);
  });

  it("does not run an « or » rule on an event it does not listen to", async () => {
    const test = await setup(rule("either", [on("UPLOAD_COMPLETED"), { id: "low", type: "METRIC", metric: "CREDIT_BALANCE_MICROS", operator: "GTE", value: 0 }], [grant], "OR"));
    await emitProfileAutomationEvent(test.context, { userId: test.id, event: "PASSWORD_CHANGED" });
    expect(await test.run()).toMatchObject({ executed: 0 });
    expect(await test.events()).toBe(0);
  });

  it("completes a failed run without paying or writing twice", async () => {
    const test = await setup(rule("done-first", [on("CREDIT_ADJUSTED")], [{ ...grant, id: "first" }]), rule("pay-and-tell", [on("CREDIT_ADJUSTED")], [grant, mail]), rule("day", [daily], [grant, mail]));
    await adjustCredits(test.context, "usr_admin", test.id, 5_000, "Cadeau", "gift");
    const put = test.repository.putRecord.bind(test.repository);
    let broken = true;
    vi.spyOn(test.repository, "putRecord").mockImplementation(async (...args: Parameters<typeof put>) => {
      if (broken && args[0] === RECORD.notification) throw new Error("disk full");
      return put(...args);
    });
    expect(await test.run()).toMatchObject({ executed: 1, failed: 2 });
    expect(await test.balance()).toBe(8_000);
    // Still the same day's run, even when it ends the day after.
    broken = false;
    test.advance(20);
    expect(await test.run()).toMatchObject({ executed: 2, failed: 0 });
    expect(await test.balance()).toBe(8_000);
    expect(await test.mails()).toHaveLength(2);
    expect(await test.events()).toBe(0);
    // Then the new day has its own.
    await test.run();
    expect(await test.balance()).toBe(9_000);
  });

  it("stops after five failures, until retried or edited", async () => {
    const broken = rule("broken", [daily], [{ id: "x", type: "GRANT_WALLET_FUNDS", amountMode: "FORMULA", valueMicros: 0, formula: "1 / 0" }]);
    const test = await setup(broken);
    for (let index = 0; index < 5; index += 1) expect(await test.run()).toMatchObject({ failed: 1 });
    expect(await test.run()).toMatchObject({ failed: 0, stopped: 1 });
    const { rules } = await automationOverview(test.context, "STANDARD");
    expect(rules.broken!.issues).toMatchObject([{ userName: "member", failures: 5, stopped: true }]);
    expect(rules.broken!.runs).toHaveLength(5);
    expect(await retryAutomationRule(test.context, "usr_admin", "STANDARD", "broken")).toBe(1);
    expect(await test.run()).toMatchObject({ failed: 1, stopped: 0 });
    await test.setRules([{ ...broken, actions: [grant] }]);
    expect(await test.run()).toMatchObject({ executed: 1 });
    expect(await test.balance()).toBe(1_000);
    expect((await automationOverview(test.context, "STANDARD")).rules.broken!.issues).toEqual([]);
  });

  it("brings the balance to an amount, up or down", async () => {
    const test = await setup(rule("month", [daily], [{ id: "set", type: "SET_BUDGET_LIMIT", valueMicros: 3_000 }]));
    await adjustCredits(test.context, "SYSTEM", test.id, 10_000, "Départ", "start");
    await test.run();
    expect(await test.balance()).toBe(3_000);
  });

  it("simulates without writing anything", async () => {
    const test = await setup();
    const snapshot = async () => JSON.stringify(await Promise.all(Object.values(RECORD).map((type) => test.repository.listRecords(type))));
    const before = await snapshot();
    const result = await simulateAutomationRule(test.context, "STANDARD", rule("draft", [on("CREDIT_ADJUSTED")], [grant, { id: "set", type: "SET_BUDGET_LIMIT", valueMicros: 500 }, mail]));
    expect(result).toMatchObject({ accounts: 1, matching: 1, waiting: 0 });
    expect(result.examples[0]!.actions).toEqual([
      { type: "GRANT_WALLET_FUNDS", amountMicros: 1_000, balanceMicros: 1_000 },
      { type: "SET_BUDGET_LIMIT", amountMicros: -500, balanceMicros: 500 },
      { type: "SEND_EMAIL", subject: "Bonjour member", note: "NO_MAIL_SERVICE" },
    ]);
    expect(await snapshot()).toBe(before);
    const saved = rule("saved", [daily], [grant]);
    await test.setRules([saved]);
    await test.run();
    expect(await simulateAutomationRule(test.context, "STANDARD", saved)).toMatchObject({ matching: 0, waiting: 1 });
  });

  it("follows the common rules, unless the profile switched one off or has its own version", async () => {
    const test = await setup();
    const common = rule("common", [daily], [{ ...mail, subject: "Commun" }]);
    const setProfile = async (patch: Partial<AccountTypeV2>) => {
      const profile = (await test.repository.getRecord<AccountTypeV2>(RECORD.accountType, "STANDARD"))!.data;
      await test.repository.putRecord(RECORD.accountType, "STANDARD", { ...profile, ...patch }, { status: "ACTIVE" });
    };
    // The three proposed rules exist and do nothing until someone switches them on.
    const { defaultAutomationRules } = await updateAppSettings(test.context, {}, "usr_admin");
    expect(defaultAutomationRules.map((item) => item.enabled)).toEqual([false, false, false]);
    expect(await test.run()).toMatchObject({ executed: 0 });

    await updateAppSettings(test.context, { defaultAutomationRules: [common] }, "usr_admin");
    await setProfile({ disabledDefaultRuleIds: ["common"] });
    expect(await test.run()).toMatchObject({ executed: 0 });
    expect(await simulateAutomationRule(test.context, "GLOBAL", common)).toMatchObject({ accounts: 0 });

    await setProfile({ disabledDefaultRuleIds: [] });
    expect(await simulateAutomationRule(test.context, "GLOBAL", common)).toMatchObject({ accounts: 1, matching: 1 });
    expect(await test.run()).toMatchObject({ executed: 1 });
    expect((await automationOverview(test.context, "GLOBAL")).rules.common!.runs).toHaveLength(1);
    expect((await automationOverview(test.context, "STANDARD")).rules.common!.runs).toHaveLength(1);

    test.advance(24);
    await setProfile({ automationRules: [{ ...common, actions: [{ ...mail, subject: "Profil" }] }] });
    expect(await test.run()).toMatchObject({ executed: 1 });
    expect((await test.mails()).map((job) => job.payload.subject).sort()).toEqual(["Commun", "Profil"]);
    expect((await automationOverview(test.context, "GLOBAL")).rules.common!.runs).toEqual([]);
  });

  it("keeps a payment made while a password is being changed", async () => {
    const test = await setup();
    const user = await getUser(test.context, test.id);
    await Promise.all([
      updatePassword(test.context, user, PASSWORD, "another horse battery staple"),
      adjustCredits(test.context, "usr_admin", test.id, 5_000, "Cadeau", "gift"),
    ]);
    expect(await test.balance()).toBe(5_000);
  });
});
