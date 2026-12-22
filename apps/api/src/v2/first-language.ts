import type { AccountTypeV2, AppSettingsV2, UserV2 } from "@s3aled/domain";
import { RECORD, type V2Context } from "./core.js";
import { t } from "./language.js";

/**
 * The first start knows nobody's language. When the installation ends, the service takes the one of the person who made it:
 * the names it prepared are translated, unless they were already changed.
 */
export async function startInLanguage(context: V2Context, language: string): Promise<void> {
  const settings = (await context.repository.getSetting<AppSettingsV2>("app"))!;
  const translated = <T extends object>(item: T, keys: ReadonlyArray<keyof T>): T =>
    ({ ...item, ...Object.fromEntries(keys.filter((key) => typeof item[key] === "string").map((key) => [key, t(item[key] as string)])) });
  await context.repository.putSetting("app", {
    ...settings,
    defaultPreferences: { ...settings.defaultPreferences, locale: language },
    defaultAutomationRules: (settings.defaultAutomationRules ?? []).map((rule) => ({
      ...translated(rule, ["label"]), actions: rule.actions.map((action) => translated(action, ["subject", "message"] as never)),
    })),
  });
  for (const { data, index } of await context.repository.listRecords<AccountTypeV2>(RECORD.accountType))
    await context.repository.putRecord(RECORD.accountType, data.id, translated(data, ["label", "description"]), index);
  for (const { data, index } of await context.repository.listRecords<UserV2>(RECORD.user))
    await context.repository.putRecord(RECORD.user, data.id, { ...data, preferences: { ...data.preferences, locale: language } }, index);
}
