/** What the public may read about the service without an account: who runs it, how it treats data, and how to reach it. */
import { type Text } from "./language.js";
import { z } from "zod";
import { getSettings, writeAudit, type V2Context } from "./core.js";
import { enqueueNotification, mailReady, sendSoon } from "./notifications.js";

export const LEGAL_PAGES = ["notice", "privacy", "terms"] as const;
const KEY = "public:legal";
/** Where the users are: each adds its own lines to the texts, and its own answer time. */
export const LEGAL_REGIONS = ["EU", "UK", "CH", "CA", "US", "BR", "OTHER"] as const;
/** `model`: the proposed text this page last followed, to offer what changed since without touching the page. */
const pageSchema = z.object({ published: z.boolean(), text: z.string().max(60_000), model: z.string().max(60_000).optional() });
export const legalSchema = z.object({
  publisher: z.string().trim().max(200),
  contactEmail: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]),
  contactText: z.string().trim().max(2_000),
  pages: z.object({ notice: pageSchema, privacy: pageSchema, terms: pageSchema }),
  reportsEnabled: z.boolean(),
  privacyRequestsEnabled: z.boolean(),
  // Absent from files written before they existed: what is set then stays.
  country: z.string().regex(/^(?:[A-Z]{2}|OTHER)$/u).optional(),
  regions: z.array(z.enum(LEGAL_REGIONS)).max(LEGAL_REGIONS.length).transform((items) => [...new Set(items)]).optional(),
  answerDays: z.number().int().min(1).max(90).optional(),
}).refine((value) => LEGAL_PAGES.every((id) => !value.pages[id].published || value.pages[id].text.trim()), { message: "A published page needs a text" });
type LegalInput = z.infer<typeof legalSchema>;
export type LegalSettings = Omit<LegalInput, "country" | "regions" | "answerDays"> & { country: string; regions: Array<(typeof LEGAL_REGIONS)[number]>; /** To answer a request about personal data. */ answerDays: number; updatedAt?: string };

const EMPTY: LegalSettings = {
  publisher: "", contactEmail: "", contactText: "", reportsEnabled: true, privacyRequestsEnabled: true, country: "FR", regions: ["EU"], answerDays: 30,
  pages: { notice: { published: false, text: "" }, privacy: { published: false, text: "" }, terms: { published: false, text: "" } },
};
export const getLegal = async (context: V2Context): Promise<LegalSettings> => ({ ...EMPTY, ...(await context.repository.getSetting<LegalSettings>(KEY)) });

export async function saveLegal(context: V2Context, actorId: string, input: LegalInput): Promise<LegalSettings> {
  const current = await getLegal(context);
  const { country = current.country, regions = current.regions, answerDays = current.answerDays } = input;
  const page = (id: (typeof LEGAL_PAGES)[number]) => { const model = input.pages[id].model ?? current.pages[id].model; return { ...input.pages[id], ...(model === undefined ? {} : { model }) }; };
  const value: LegalSettings = { ...input, country, regions, answerDays, pages: { notice: page("notice"), privacy: page("privacy"), terms: page("terms") }, updatedAt: context.now().toISOString() };
  await context.repository.putSetting(KEY, value);
  await writeAudit(context, actorId, "legal.update", "settings", undefined, { published: LEGAL_PAGES.filter((id) => input.pages[id].published) });
  return value;
}

/** Which links the public pages show: never one that leads to nothing. */
export async function legalLinks(context: V2Context) {
  const legal = await getLegal(context);
  return {
    pages: LEGAL_PAGES.filter((id) => legal.pages[id].published),
    contact: Boolean(legal.contactEmail || legal.contactText),
    reports: legal.reportsEnabled,
    privacyRequests: legal.privacyRequestsEnabled,
  };
}

/** One plain message, without template. Never makes the action that causes it fail. */
export async function sendNotice(context: V2Context, recipients: string[], subject: Text, message: Text, displayName = "", language?: string): Promise<void> {
  try {
    if (!recipients.length || !mailReady(await getSettings(context))) return;
    const jobs: string[] = [];
    for (const recipient of new Set(recipients)) jobs.push(await enqueueNotification(context, { kind: "SERVICE_NOTICE", recipient, ...(language ? { language } : {}), payload: { subject, message, displayName } }));
    sendSoon(context, jobs);
  } catch {
    // The request or the decision is recorded and shown in the application anyway.
  }
}
