import { later } from "./language.js";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import { randomInt } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import type { UserV2 } from "@s3aled/domain";
import { IDENTITY_CONDITIONS, usernameSchema, type DomainExceptionV2, type DomainRuleInputV2 } from "@s3aled/contracts";
import { hashOpaqueToken, hashPasswordV2, randomOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { createUser, getAccountType, getSettings, putUserKeepingBalances, RECORD, RESCUE_ACCOUNT_KEY, validateAccountPassword, writeAudit, type V2Context } from "./core.js";
import { V2DomainError } from "@s3aled/domain";
import { getConnector, linkIdentity, readClaim, type OidcIdentity } from "./oidc.js";
import { enqueueNotification, mailReady, sendSoon } from "./notifications.js";

/** Rule for every address whose domain has no card of its own. */
export const OTHER_DOMAINS = "*";
const CODE_TTL_MS = 10 * 60_000;
const MAX_CODE_ATTEMPTS = 5;

/** How people whose address ends with this domain get an account, and which profile they receive. */
export interface MailDomainV2 extends DomainRuleInputV2 {
  id: string;
  dnsToken: string;
  verifiedAt?: string;
  checkedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface SignupCode { email: string; codeHash: string; attempts: number; expiresAt: string }
export interface PendingSignupV2 { id: string; email: string; displayName: string; passwordHash: string; domainId: string; createdAt: string; external?: ExternalIdentityRef; /** What the groups decided at the sign-in that made the request. */ decision?: { accountTypeId: string; exceptionId?: string; expiresInDays?: number } }
export interface ExternalIdentityRef { connectorId: string; subject: string }

export type SignupOutcome = "AUTO" | "APPROVAL" | "INVITE" | "REFUSED";
export type SignInMode = DomainRuleInputV2["signIn"];
export interface DomainDecision {
  domainId: string;
  outcome: SignupOutcome;
  accountTypeId: string;
  /** Why the outcome is stricter than the rule: nothing is automatic before the DNS proof. */
  waitingForDns: boolean;
  /** Its DNS record proves the domain belongs to this service. */
  domainProven: boolean;
  signIn: SignInMode;
  connectorId?: string;
  profileSync: DomainRuleInputV2["profileSync"];
  exceptionId?: string;
  exceptionLabel?: string;
  expiresInDays?: number;
  /** Exceptions left out because the provider did not send what they look at. */
  skipped: string[];
}

export const domainOf = (email: string) => email.trim().toLowerCase().split("@").at(-1) ?? "";
const codeId = (email: string) => `sgc_${hashOpaqueToken(email, "signup-code")}`;
export const requestId = (email: string) => `sgr_${hashOpaqueToken(email, "signup-request")}`;

const defaultOther = (now: string): MailDomainV2 => ({ id: OTHER_DOMAINS, signup: "INVITE", accountTypeId: "STANDARD", profileSync: "ALWAYS", signIn: "PASSWORD", exceptions: [], dnsToken: "", createdAt: now, updatedAt: now });

export async function getDomain(context: V2Context, id: string): Promise<MailDomainV2 | undefined> {
  const found = (await context.repository.getRecord<MailDomainV2>(RECORD.domain, id))?.data;
  // Cards saved before the sign-in modes existed.
  return found ? { ...found, signIn: found.signIn ?? "PASSWORD", exceptions: found.exceptions ?? [] } : (id === OTHER_DOMAINS ? defaultOther(context.now().toISOString()) : undefined);
}

const matches = (value: string, wanted: string) => {
  const [text, pattern] = [value.trim().toLowerCase(), wanted.trim().toLowerCase()];
  return pattern.startsWith("*") ? text.endsWith(pattern.slice(1)) : pattern.endsWith("*") ? text.startsWith(pattern.slice(0, -1)) : text === pattern;
};
/** undefined: the provider did not send what this condition looks at. */
function conditionHolds(condition: DomainExceptionV2["conditions"][number], email: string, identity?: Pick<OidcIdentity, "groups" | "claims">): boolean | undefined {
  const domain = domainOf(email);
  const claim = condition.field === "CLAIM" && identity ? readClaim(identity.claims, condition.claim ?? "") : undefined;
  const values = condition.field === "ADDRESS" ? [email]
    : condition.field === "GROUP" ? identity?.groups
    : condition.field === "CLAIM" ? (claim === undefined || claim === null ? undefined : ([] as unknown[]).concat(claim).map(String))
    : [domain];
  if (!values) return undefined;
  const found = condition.field === "SUBDOMAIN"
    ? condition.values.some((wanted) => { const name = wanted.trim().toLowerCase().replace(/^\*?\./u, ""); return domain === name || domain.endsWith(`.${name}`); })
    : values.some((value) => condition.values.some((wanted) => matches(value, wanted)));
  return condition.not ? !found : found;
}
/** true, false, or undefined when an information is missing and could change the answer. */
function exceptionHolds(exception: DomainExceptionV2, email: string, identity?: Pick<OidcIdentity, "groups" | "claims">): boolean | undefined {
  const results = exception.conditions.map((condition) => conditionHolds(condition, email, identity));
  if (exception.match === "ANY") return results.includes(true) ? true : results.includes(undefined) ? undefined : false;
  return results.includes(false) ? false : results.includes(undefined) ? undefined : true;
}

/** Its own card, else the card of the parent domain when an exception names this subdomain, else "every other domain". */
async function cardFor(context: V2Context, email: string): Promise<MailDomainV2> {
  const name = domainOf(email);
  const own = await getDomain(context, name);
  if (own) return own;
  const parts = name.split(".");
  for (let index = 1; index < parts.length - 1; index += 1) {
    const parent = await getDomain(context, parts.slice(index).join("."));
    if (parent?.exceptions.some((item) => item.enabled && item.conditions.some((condition) => condition.field === "SUBDOMAIN" && !condition.not && conditionHolds(condition, email)))) return parent;
  }
  return (await getDomain(context, OTHER_DOMAINS))!;
}

/** The single place that decides: used by the sign-up page, by the admin's address tester and when an account is created. */
export async function decideForAddress(context: V2Context, address: string, identity?: Pick<OidcIdentity, "groups" | "claims">): Promise<DomainDecision> {
  const email = address.trim().toLowerCase();
  const domain = await cardFor(context, email);
  const enabled = domain.exceptions.filter((item) => item.enabled);
  // The first true exception decides, then the rule of the domain.
  const exception = enabled.find((item) => exceptionHolds(item, email, identity) === true);
  const before = enabled.find((item) => !usesIdentity(item) && exceptionHolds(item, email) === true);
  const rule = { signup: exception?.actions.signup ?? domain.signup, accountTypeId: exception?.actions.accountTypeId ?? domain.accountTypeId };
  const open = rule.signup === "AUTO" || rule.signup === "APPROVAL";
  const proven = Boolean(domain.verifiedAt);
  const signIn = domain.connectorId && (proven || domain.id === OTHER_DOMAINS) ? before?.actions.signIn ?? domain.signIn : "PASSWORD";
  // "All other domains" can never be proven: an administrator validates each account.
  const outcome = domain.id === OTHER_DOMAINS ? (rule.signup === "AUTO" ? "APPROVAL" : rule.signup) : open && !proven ? "INVITE" : rule.signup;
  return {
    domainId: domain.id, outcome, accountTypeId: rule.accountTypeId, waitingForDns: open && !proven && domain.id !== OTHER_DOMAINS,
    domainProven: proven, signIn, profileSync: domain.profileSync,
    ...(domain.connectorId ? { connectorId: domain.connectorId } : {}),
    ...(exception ? { exceptionId: exception.id, exceptionLabel: exception.label } : {}),
    ...(exception?.actions.expiresInDays ? { expiresInDays: exception.actions.expiresInDays } : {}),
    skipped: identity ? enabled.slice(0, exception ? enabled.indexOf(exception) : undefined).filter((item) => exceptionHolds(item, email, identity) === undefined).map((item) => item.label) : [],
  };
}
const usesIdentity = (exception: DomainExceptionV2) => exception.conditions.some((condition) => (IDENTITY_CONDITIONS as readonly string[]).includes(condition.field));

/** Every card, with the sign-in it uses even when only an exception asks for it. */
export async function listDomainRules(context: V2Context) {
  const ids = (await context.repository.listRecords<MailDomainV2>(RECORD.domain)).map((record) => record.id);
  const cards = (await Promise.all(ids.map((id) => getDomain(context, id)))).filter((item): item is MailDomainV2 => Boolean(item));
  return cards.map((card) => ({ id: card.id, connectorId: card.connectorId, signIn: signInsOf(card).find((mode) => mode === "OIDC_REQUIRED") ?? signInsOf(card).find((mode) => mode === "OIDC_OPTIONAL") ?? "PASSWORD" }));
}
const signInsOf = (rule: Pick<DomainRuleInputV2, "signIn" | "exceptions">): SignInMode[] => [rule.signIn, ...rule.exceptions.flatMap((item) => (item.enabled && item.actions.signIn ? [item.actions.signIn] : []))];

/** A password is refused where the domain requires its identity provider. The rescue account always gets in. */
export async function assertPasswordSignIn(context: V2Context, user: UserV2) {
  if (!user.email || (await context.repository.getSetting<string>(RESCUE_ACCOUNT_KEY)) === user.id) return;
  const { signIn, connectorId } = await decideForAddress(context, user.email);
  if (signIn === "OIDC_REQUIRED") throw new V2DomainError("OIDC_REQUIRED", "This domain signs in with its identity provider", 403, { connectorId });
}

/** An address decides how its account signs in: its owner cannot leave, or enter, such a domain alone. */
export async function assertOwnEmailChange(context: V2Context, user: UserV2, email: string | null) {
  if ((email?.toLowerCase() ?? undefined) === user.email || user.role === "SUPERADMIN") return;
  const signIns = await Promise.all([user.email, email].map(async (address) => (address ? (await decideForAddress(context, address)).signIn : "PASSWORD")));
  if (user.passwordless || signIns.some((mode) => mode !== "PASSWORD")) throw new V2DomainError("EMAIL_MANAGED_BY_DOMAIN", "This address is managed by its domain", 409);
}

export async function setRescueAccount(context: V2Context, actorId: string, userId: string | null) {
  const required = (await listDomainRules(context)).some((rule) => rule.signIn === "OIDC_REQUIRED");
  if (!userId && required) throw new V2DomainError("RESCUE_ACCOUNT_REQUIRED", "A domain requires its identity provider: keep a rescue account", 409);
  if (userId) {
    const user = (await context.repository.getRecord<UserV2>(RECORD.user, userId))?.data;
    if (!user || user.role !== "SUPERADMIN" || user.status !== "ACTIVE" || user.passwordless || user.accountExpiresAt) throw new V2DomainError("RESCUE_ACCOUNT_INVALID", "The rescue account must be an active super administrator with a password and no expiry", 409);
  }
  await context.repository.putSetting(RESCUE_ACCOUNT_KEY, userId ?? "");
  await writeAudit(context, actorId, "security.rescue_account", "user", userId ?? undefined);
}

/** The sign-in page only offers "create an account" when at least one address could obtain one. */
export async function signupOpen(context: V2Context): Promise<boolean> {
  if (!mailReady(await getSettings(context))) return false;
  const records = await context.repository.listRecords<MailDomainV2>(RECORD.domain);
  return records.some(({ data }) => (data.signup === "AUTO" || data.signup === "APPROVAL") && (data.id === OTHER_DOMAINS || Boolean(data.verifiedAt)));
}

const activeUsers = async (context: V2Context) =>
  (await context.repository.listRecords<UserV2>(RECORD.user)).map((record) => record.data).filter((user) => user.status !== "DELETED");
const follows = (user: UserV2, domainId: string) => user.domainId === domainId && user.profileSource === "DOMAIN";

export async function listDomains(context: V2Context) {
  const users = await activeUsers(context);
  const stored = (await context.repository.listRecords<MailDomainV2>(RECORD.domain)).map((record) => record.data).filter((item) => item.id !== OTHER_DOMAINS);
  const all = [...stored.sort((a, b) => a.id.localeCompare(b.id)), (await getDomain(context, OTHER_DOMAINS))!];
  const known = new Set(stored.map((item) => item.id));
  return all.map((card) => {
    const item = { ...card, signIn: card.signIn ?? "PASSWORD", exceptions: card.exceptions ?? [] };
    const matching = users.filter((user) => user.email && (item.id === OTHER_DOMAINS ? !known.has(domainOf(user.email)) : domainOf(user.email) === item.id));
    return {
      ...item,
      dnsRecord: item.id === OTHER_DOMAINS ? null : { name: dnsName(item.id), value: dnsValue(item) },
      accounts: { matching: matching.length, following: users.filter((user) => follows(user, item.id)).length },
    };
  });
}

async function putDomain(context: V2Context, domain: MailDomainV2) {
  await context.repository.putRecord(RECORD.domain, domain.id, domain, { status: domain.signup, createdAt: domain.createdAt, updatedAt: domain.updatedAt });
}

export async function createDomain(context: V2Context, actorId: string, id: string) {
  if (await context.repository.getRecord(RECORD.domain, id)) throw new V2DomainError("DOMAIN_EXISTS", "This domain already has a card", 409);
  const now = context.now().toISOString();
  await putDomain(context, { ...defaultOther(now), id, dnsToken: randomOpaqueToken() });
  await writeAudit(context, actorId, "domain.create", "domain", id);
}

/** Saves the rule, then moves the accounts that follow it. Accounts whose profile was chosen by hand never move. */
export async function saveDomain(context: V2Context, actorId: string, id: string, input: DomainRuleInputV2) {
  const current = await getDomain(context, id);
  if (!current) throw new V2DomainError("DOMAIN_NOT_FOUND", "Domain not found", 404);
  for (const profile of [input.accountTypeId, ...input.exceptions.flatMap((item) => item.actions.accountTypeId ?? [])]) await assertUserProfile(context, profile);
  const modes = signInsOf(input);
  if (modes.some((mode) => mode !== "PASSWORD")) {
    if (!input.connectorId) throw new V2DomainError("OIDC_CONNECTOR_MISSING", "Choose the connector of this domain", 400);
    const connector = await getConnector(context, input.connectorId);
    if (!connector.enabled) throw new V2DomainError("OIDC_DISABLED", "This connector is off", 409);
    if (modes.includes("OIDC_REQUIRED")) {
      // Never lock anybody out on a guess: a proven domain, a sign-in that worked, and a way back in.
      if (id === OTHER_DOMAINS || !current.verifiedAt) throw new V2DomainError("DOMAIN_NOT_VERIFIED", "Verify the domain first", 409);
      if (!connector.lastSuccessAt) throw new V2DomainError("OIDC_NOT_TESTED", "Test this connector first", 409);
      if (!(await context.repository.getSetting<string>(RESCUE_ACCOUNT_KEY))) throw new V2DomainError("RESCUE_ACCOUNT_REQUIRED", "Choose a rescue account first", 409);
    }
  }
  const { connectorId: _connector, ...previous } = current;
  const now = context.now().toISOString();
  let moved = 0;
  await context.repository.transaction(async () => {
    await putDomain(context, { ...previous, ...input, updatedAt: now });
    if (input.profileSync === "ALWAYS")
      for (const user of await activeUsers(context)) {
        if (!follows(user, id) || !user.email) continue;
        // Groups are only known at a sign-in: until the next one, their exception keeps deciding for the account.
        const byGroup = input.exceptions.find((item) => item.enabled && item.id === user.domainExceptionId && usesIdentity(item));
        const accountTypeId = byGroup ? byGroup.actions.accountTypeId ?? input.accountTypeId : (await decideForAddress(context, user.email)).accountTypeId;
        if (user.accountTypeId === accountTypeId) continue;
        await putUserKeepingBalances(context, { ...user, accountTypeId, updatedAt: now });
        moved += 1;
      }
    await writeAudit(context, actorId, "domain.update", "domain", id, { signup: input.signup, signIn: input.signIn, accountTypeId: input.accountTypeId, exceptions: input.exceptions.length, moved });
  });
  return { moved };
}

/** Accounts stay, with the profile they have now. */
export async function deleteDomain(context: V2Context, actorId: string, id: string) {
  if (id === OTHER_DOMAINS || !(await context.repository.getRecord(RECORD.domain, id))) throw new V2DomainError("DOMAIN_NOT_FOUND", "Domain not found", 404);
  const now = context.now().toISOString();
  await context.repository.transaction(async () => {
    for (const user of await activeUsers(context))
      if (user.domainId === id) {
        const { domainId: _domain, profileSource: _source, domainExceptionId: _exception, ...rest } = user;
        await putUserKeepingBalances(context, { ...rest, updatedAt: now });
      }
    await context.repository.deleteRecord(RECORD.domain, id);
    await writeAudit(context, actorId, "domain.delete", "domain", id);
  });
}

/** Administrator profiles are only ever given by hand. */
async function assertUserProfile(context: V2Context, accountTypeId: string) {
  const type = await getAccountType(context, accountTypeId);
  if (type.role !== "USER") throw new V2DomainError("DOMAIN_PROFILE_FORBIDDEN", "A domain cannot give an administrator profile", 409);
}

const dnsName = (id: string) => `_s3aled.${id}`;
const dnsValue = (domain: MailDomainV2) => `s3aled-verification=${domain.dnsToken}`;

export async function verifyDomain(context: V2Context, actorId: string, id: string) {
  const domain = id === OTHER_DOMAINS ? undefined : await getDomain(context, id);
  if (!domain) throw new V2DomainError("DOMAIN_NOT_FOUND", "Domain not found", 404);
  const records = await (context.resolveTxt ?? resolveTxt)(dnsName(id)).catch(() => [] as string[][]);
  const verified = records.some((chunks) => chunks.join("").trim() === dnsValue(domain));
  const now = context.now().toISOString();
  const { verifiedAt: previous, ...rest } = domain;
  // A resolver that fails today does not undo yesterday's proof.
  await putDomain(context, { ...rest, checkedAt: now, ...(verified ? { verifiedAt: now } : previous ? { verifiedAt: previous } : {}), updatedAt: now });
  if (verified && !previous) await writeAudit(context, actorId, "domain.verify", "domain", id);
  return { verified };
}

/** Puts an account back under its domain's rule: the way back from a profile chosen by hand. */
export async function followDomain(context: V2Context, actorId: string, userId: string) {
  const user = (await context.repository.getRecord<UserV2>(RECORD.user, userId))?.data;
  if (!user || user.status === "DELETED") throw new V2DomainError("USER_NOT_FOUND", "User not found", 404);
  if (user.role !== "USER") throw new V2DomainError("DOMAIN_PROFILE_FORBIDDEN", "An administrator's profile is chosen by hand", 409);
  if (!user.email) throw new V2DomainError("DOMAIN_EMAIL_REQUIRED", "This account has no e-mail address", 409);
  const { domainId, accountTypeId, exceptionId } = await decideForAddress(context, user.email);
  const { domainExceptionId: _exception, ...account } = user;
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, { ...account, domainId, accountTypeId, ...(exceptionId ? { domainExceptionId: exceptionId } : {}), profileSource: "DOMAIN", updatedAt: context.now().toISOString() });
    await writeAudit(context, actorId, "user.follow_domain", "user", user.id, { domainId });
  });
}

// ─── Sign-up ─────────────────────────────────────────────────────────────────

/** Always sends a code when the domain is open, whether or not the address has an account: the answer never tells. */
export async function requestSignup(context: V2Context, email: string): Promise<{ outcome: SignupOutcome | "OIDC" }> {
  const settings = await getSettings(context);
  if (!mailReady(settings)) throw new V2DomainError("SIGNUP_UNAVAILABLE", "No e-mail service is configured", 503);
  const { outcome, signIn } = await decideForAddress(context, email);
  if (signIn === "OIDC_REQUIRED") return { outcome: "OIDC" };
  if (outcome === "INVITE" || outcome === "REFUSED") return { outcome };
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const now = context.now();
  const pending: SignupCode = { email, codeHash: hashOpaqueToken(code, context.config.tokenPepper), attempts: 0, expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString() };
  await context.repository.putRecord(RECORD.signup, codeId(email), pending, { status: "CODE", createdAt: now.toISOString(), updatedAt: now.toISOString() });
  const job = await enqueueNotification(context, { kind: "LINK_CODE", recipient: email, payload: { linkLabel: later("votre compte {appName}", { appName: settings.branding.appName }), accessCode: code } });
  sendSoon(context, [job]);
  return { outcome };
}

export async function completeSignup(context: V2Context, input: { email: string; code: string; displayName: string; password: string }): Promise<{ outcome: "CREATED" | "PENDING"; username?: string }> {
  // A weak password must not burn the code.
  validateAccountPassword(await getSettings(context), input.password, input.email.split("@")[0]!);
  const id = codeId(input.email);
  const proven = await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.signup, id);
    const record = await context.repository.getRecord<SignupCode>(RECORD.signup, id);
    if (!record || record.data.attempts >= MAX_CODE_ATTEMPTS || new Date(record.data.expiresAt).getTime() <= context.now().getTime()) return false;
    if (verifyOpaqueToken(input.code, record.data.codeHash, context.config.tokenPepper)) {
      await context.repository.deleteRecord(RECORD.signup, id);
      return true;
    }
    await context.repository.putRecord(RECORD.signup, id, { ...record.data, attempts: record.data.attempts + 1 }, record.index);
    return false;
  });
  if (!proven) throw new V2DomainError("SIGNUP_CODE_INVALID", "This code is wrong or no longer valid", 403);
  // The person has just proven the address is theirs: they may now learn that it already has an account.
  if ((await activeUsers(context)).some((user) => user.email === input.email)) throw new V2DomainError("SIGNUP_ACCOUNT_EXISTS", "This address already has an account", 409);
  // The rule may have changed since the code was sent.
  const decision = await decideForAddress(context, input.email);
  if (decision.outcome === "INVITE" || decision.outcome === "REFUSED" || decision.signIn === "OIDC_REQUIRED") throw new V2DomainError("SIGNUP_CLOSED", "Accounts are no longer open for this address", 403);
  const now = context.now().toISOString();
  const signup: PendingSignupV2 = { id: requestId(input.email), email: input.email, displayName: input.displayName, passwordHash: await hashPasswordV2(input.password), domainId: decision.domainId, createdAt: now };
  if (decision.outcome === "AUTO") return { outcome: "CREATED", username: (await openAccount(context, "SYSTEM", signup, decision)).username };
  await context.repository.putRecord(RECORD.signup, signup.id, signup, { status: "PENDING", createdAt: now, updatedAt: now });
  await writeAudit(context, "SYSTEM", "signup.request", "signup", signup.id, { domainId: decision.domainId });
  await raiseAlert(context, "SIGNUP_REQUEST", signup.id, later("{displayName} demande un compte", { displayName: signup.displayName }), later("Adresse : {email}", { email: signup.email }));
  return { outcome: "PENDING" };
}

export async function openAccount(context: V2Context, actorId: string, signup: PendingSignupV2, decision: Pick<DomainDecision, "domainId" | "accountTypeId" | "exceptionId" | "expiresInDays">) {
  const { external } = signup;
  await assertUserProfile(context, decision.accountTypeId);
  return createUser(context, actorId, {
    username: await freeUsername(context, signup.email),
    displayName: signup.displayName,
    email: signup.email,
    role: "USER",
    password: "",
    accountTypeId: decision.accountTypeId,
    initialCreditMicros: 0,
    accountExpiresAt: decision.expiresInDays ? new Date(context.now().getTime() + decision.expiresInDays * 86_400_000).toISOString() : null,
    signup: {
      passwordHash: signup.passwordHash, domainId: decision.domainId, exceptionId: decision.exceptionId,
      ...(external ? { passwordless: true, onCreate: (userId: string) => linkIdentity(context, userId, external) } : {}),
    },
  });
}

/** claire.martin@… → claire.martin, then claire.martin2 when it is taken. */
async function freeUsername(context: V2Context, email: string) {
  const cleaned = email.split("@")[0]!.normalize("NFD").replace(/[^a-z0-9._-]/gu, "").replace(/^[^a-z0-9]+/u, "").slice(0, 56);
  const base = usernameSchema.safeParse(cleaned).success ? cleaned : `compte-${cleaned || "invite"}`;
  for (let suffix = 1; ; suffix += 1) {
    const username = suffix === 1 ? base : `${base}${suffix}`;
    if (!(await context.repository.findByUsername(RECORD.user, username))) return username;
  }
}

export async function listSignups(context: V2Context) {
  const records = await context.repository.listRecords<PendingSignupV2>(RECORD.signup, { status: ["PENDING"] });
  return records.map(({ data: { passwordHash: _hash, external: _external, decision: _decision, ...safe } }) => safe);
}

export async function decideSignup(context: V2Context, actorId: string, id: string, approved: boolean) {
  const signup = (await context.repository.listRecords<PendingSignupV2>(RECORD.signup, { status: ["PENDING"] })).find((record) => record.id === id)?.data;
  if (!signup) throw new V2DomainError("SIGNUP_NOT_FOUND", "Sign-up request not found", 404);
  let username: string | undefined;
  if (approved) {
    if ((await activeUsers(context)).some((user) => user.email === signup.email)) throw new V2DomainError("SIGNUP_ACCOUNT_EXISTS", "This address already has an account", 409);
    username = (await openAccount(context, actorId, signup, { ...(await decideForAddress(context, signup.email)), ...signup.decision })).username;
  }
  await context.repository.deleteRecord(RECORD.signup, id);
  await writeAudit(context, actorId, approved ? "signup.approve" : "signup.refuse", "signup", id);
  await resolveAlert(context, "SIGNUP_REQUEST", id);
  if (approved && mailReady(await getSettings(context))) {
    const job = await enqueueNotification(context, {
      kind: "PROFILE_AUTOMATION",
      recipient: signup.email,
      payload: { displayName: signup.displayName, subject: later("Votre compte est ouvert"), message: signup.external ? later("Votre compte est ouvert. Connectez-vous avec votre compte d’entreprise sur {appOrigin}", { appOrigin: context.config.appOrigin }) : later("Votre compte est ouvert. Votre identifiant est {username}.\n\nConnectez-vous sur {appOrigin}", { username: username ?? "", appOrigin: context.config.appOrigin }) },
    });
    sendSoon(context, [job]);
  }
  return { username };
}
