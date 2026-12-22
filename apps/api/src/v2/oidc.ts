/** Sign-in through a company's identity provider (OpenID Connect, authorization code with PKCE). */
import { later } from "./language.js";
import { raiseAlert } from "./admin-alerts.js";
import { constants, createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import type { UserV2 } from "@s3aled/domain";
import { V2DomainError } from "@s3aled/domain";
import type { OidcConnectorInputV2 } from "@s3aled/contracts";
import { decryptServerSecret, encryptServerSecret, hashOpaqueToken, hashPasswordV2, randomOpaqueToken, verifyPasswordV2 } from "@s3aled/auth";
import { getAccountType, getUser, isAccountExpired, putUserKeepingBalances, RECORD, writeAudit, type V2Context } from "./core.js";
import { decideForAddress, listDomainRules, openAccount, requestId, type DomainDecision, type ExternalIdentityRef, type PendingSignupV2 } from "./domains.js";

/** What the provider said about the person, once verified. */
export interface OidcIdentity { subject: string; email?: string; emailVerified?: boolean; name?: string; groups?: string[]; claims: Record<string, unknown> }

export interface OidcConnectorV2 extends Omit<OidcConnectorInputV2, "clientSecret"> {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Last complete sign-in, a test included: required before a domain can depend on it. */
  lastSuccessAt?: string;
  /** Names of the fields received then, never their values. */
  receivedFields?: string[];
  /** Groups already seen, so the administrator can name them. */
  seenGroups?: string[];
}
export interface ExternalIdentityV2 { id: string; connectorId: string; subject: string; userId: string; linkedAt: string; lastSignInAt: string }

export const secretKey = (id: string) => `connector:oidc:secret:${id}`;
const identityId = (connectorId: string, subject: string) => `eid_${hashOpaqueToken(`${connectorId}\n${subject}`, "external-identity")}`;
export const redirectUri = (context: V2Context) => `${context.config.apiOrigin}/v2/auth/oidc/callback`;
const trimSlash = (value: string) => value.replace(/\/+$/u, "");

// ─── Connectors ──────────────────────────────────────────────────────────────

export async function listConnectors(context: V2Context): Promise<OidcConnectorV2[]> {
  return (await context.repository.listRecords<OidcConnectorV2>(RECORD.oidcConnector, { newestFirst: false })).map((record) => record.data);
}
export async function getConnector(context: V2Context, id: string): Promise<OidcConnectorV2> {
  const connector = (await context.repository.getRecord<OidcConnectorV2>(RECORD.oidcConnector, id))?.data;
  if (!connector) throw new V2DomainError("OIDC_UNKNOWN", "Unknown connector", 404);
  return connector;
}
async function putConnector(context: V2Context, connector: OidcConnectorV2) {
  await context.repository.putRecord(RECORD.oidcConnector, connector.id, connector, { status: connector.enabled ? "ENABLED" : "DISABLED", createdAt: connector.createdAt, updatedAt: connector.updatedAt });
}
const identitiesOf = async (context: V2Context, connectorId: string) =>
  (await context.repository.listRecords<ExternalIdentityV2>(RECORD.externalIdentity)).map((record) => record.data).filter((item) => item.connectorId === connectorId);

export async function connectorsOverview(context: V2Context) {
  const [connectors, rules, identities] = await Promise.all([listConnectors(context), listDomainRules(context), context.repository.listRecords<ExternalIdentityV2>(RECORD.externalIdentity)]);
  return {
    redirectUri: redirectUri(context),
    items: await Promise.all(connectors.map(async (connector) => ({
      ...connector,
      secretConfigured: Boolean((await context.repository.getSetting<{ encrypted: string }>(secretKey(connector.id)))?.encrypted),
      domains: rules.filter((rule) => rule.signIn !== "PASSWORD" && rule.connectorId === connector.id).map((rule) => rule.id),
      accounts: identities.filter((record) => record.data.connectorId === connector.id).length,
    }))),
  };
}

export async function saveConnector(context: V2Context, actorId: string, id: string, input: OidcConnectorInputV2) {
  const { clientSecret, ...rest } = input;
  endpoint(context, rest.issuer);
  const existing = (await context.repository.getRecord<OidcConnectorV2>(RECORD.oidcConnector, id))?.data;
  const sameIssuer = !existing || trimSlash(existing.issuer) === trimSlash(rest.issuer);
  // The unique identifiers belong to the provider: with another one, somebody else could own the same identifier.
  if (!sameIssuer && (await identitiesOf(context, id)).length) throw new V2DomainError("OIDC_ISSUER_LOCKED", "Accounts are linked to this provider", 409);
  if (existing && !rest.enabled) await assertUnused(context, id);
  const now = context.now().toISOString();
  if (clientSecret) await context.repository.putSetting(secretKey(id), { encrypted: encryptServerSecret(clientSecret, context.config.sessionSecret), updatedAt: now });
  const { lastSuccessAt, ...kept } = existing ?? { createdAt: now };
  // Another client or provider has not been proven to work yet.
  const proven = sameIssuer && existing?.clientId === rest.clientId && !clientSecret ? lastSuccessAt : undefined;
  await putConnector(context, { ...kept, ...rest, id, updatedAt: now, ...(proven ? { lastSuccessAt: proven } : {}) });
  await writeAudit(context, actorId, "oidc.connector_save", "oidc_connector", id, { issuer: rest.issuer, enabled: rest.enabled });
}

async function assertUnused(context: V2Context, id: string) {
  const domains = (await listDomainRules(context)).filter((rule) => rule.signIn !== "PASSWORD" && rule.connectorId === id).map((rule) => rule.id);
  if (domains.length) throw new V2DomainError("OIDC_IN_USE", "A domain signs in with this connector", 409, { domains });
}

export async function deleteConnector(context: V2Context, actorId: string, id: string) {
  await getConnector(context, id);
  await assertUnused(context, id);
  const identities = await identitiesOf(context, id);
  for (const { userId } of identities) {
    const user = (await context.repository.getRecord<UserV2>(RECORD.user, userId))?.data;
    if (user && user.status !== "DELETED" && user.passwordless) throw new V2DomainError("OIDC_ACCOUNTS_DEPEND", "Some accounts can only sign in with this connector", 409);
  }
  await context.repository.transaction(async () => {
    for (const identity of identities) await context.repository.deleteRecord(RECORD.externalIdentity, identity.id);
    await context.repository.deleteRecord(RECORD.oidcConnector, id);
    await context.repository.putSetting(secretKey(id), { encrypted: "", updatedAt: context.now().toISOString() });
    await writeAudit(context, actorId, "oidc.connector_delete", "oidc_connector", id);
  });
}

// ─── Protocol ────────────────────────────────────────────────────────────────

interface Discovery { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string; userinfo_endpoint?: string; token_endpoint_auth_methods_supported?: string[] }
type Jwk = JsonWebKey & { kid?: string; use?: string };
const CACHE_MS = 10 * 60_000;
const documents = new Map<string, { at: number; value: unknown }>();

const providerError = (reason: string) => new V2DomainError("OIDC_PROVIDER_FAILED", "The identity provider did not answer as expected", 502, { reason });

/** HTTPS only, except towards this very machine outside production. */
function endpoint(context: V2Context, value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const local = context.config.nodeEnv !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(url?.hostname ?? "");
  if (!url || url.username || url.password || !(url.protocol === "https:" || (url.protocol === "http:" && local))) throw new V2DomainError("OIDC_ADDRESS_INVALID", "The provider address must use https", 400);
  return value;
}

async function fetchJson(context: V2Context, url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(endpoint(context, url), { ...init, redirect: "error", signal: AbortSignal.timeout(8_000) });
    text = await response.text();
  } catch (error) {
    if (error instanceof V2DomainError) throw error;
    throw providerError("UNREACHABLE");
  }
  if (text.length > 1_000_000) throw providerError("TOO_LARGE");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw providerError(response.ok ? "NOT_JSON" : `HTTP_${response.status}`); }
  // "invalid_client", "invalid_grant"…: a code of the standard, safe to show.
  if (!response.ok) throw providerError(/^[a-z_]{3,40}$/u.test(String((value as { error?: unknown }).error)) ? String((value as { error: string }).error) : `HTTP_${response.status}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw providerError("NOT_JSON");
  return value as Record<string, unknown>;
}

async function cached<T>(context: V2Context, url: string, fresh = false): Promise<T> {
  const known = documents.get(url);
  if (known && Date.now() - known.at < (fresh ? 30_000 : CACHE_MS)) return known.value as T;
  const value = await fetchJson(context, url);
  if (documents.size > 100) documents.clear();
  documents.set(url, { at: Date.now(), value });
  return value as T;
}

export async function discover(context: V2Context, connector: Pick<OidcConnectorV2, "issuer">): Promise<Discovery> {
  const found = await cached<Discovery>(context, `${trimSlash(connector.issuer)}/.well-known/openid-configuration`);
  if (typeof found.issuer !== "string" || trimSlash(found.issuer) !== trimSlash(connector.issuer)) throw providerError("ISSUER_MISMATCH");
  for (const key of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) if (typeof found[key] !== "string") throw providerError(`MISSING_${key.toUpperCase()}`);
  endpoint(context, found.authorization_endpoint);
  return found;
}

const HASHES: Record<string, { hash: string | null; type: string; pss?: boolean }> = {
  RS256: { hash: "sha256", type: "RSA" }, RS384: { hash: "sha384", type: "RSA" }, RS512: { hash: "sha512", type: "RSA" },
  PS256: { hash: "sha256", type: "RSA", pss: true }, PS384: { hash: "sha384", type: "RSA", pss: true }, PS512: { hash: "sha512", type: "RSA", pss: true },
  ES256: { hash: "sha256", type: "EC" }, ES384: { hash: "sha384", type: "EC" }, ES512: { hash: "sha512", type: "EC" },
  EdDSA: { hash: null, type: "OKP" },
};
const decodePart = (part: string | undefined): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* same answer below */ }
  throw providerError("TOKEN_MALFORMED");
};

async function verifyIdToken(context: V2Context, discovery: Discovery, clientId: string, nonce: string, token: unknown): Promise<Record<string, unknown>> {
  if (typeof token !== "string") throw providerError("NO_ID_TOKEN");
  const [head, body, signature, extra] = token.split(".");
  const header = decodePart(head);
  const claims = decodePart(body);
  // The accepted algorithms are listed here, never read from the token alone: "none" and shared-secret ones are out.
  const algorithm = HASHES[String(header["alg"])];
  if (!algorithm || !signature || extra !== undefined) throw providerError("TOKEN_ALGORITHM");
  const matching = (keys: Jwk[]) => keys.filter((key) => key.kty === algorithm.type && key.use !== "enc" && (header["kid"] === undefined || key.kid === header["kid"]));
  let keys = matching((await cached<{ keys?: Jwk[] }>(context, discovery.jwks_uri)).keys ?? []);
  // The provider may have changed its keys since the last read.
  if (!keys.length) keys = matching((await cached<{ keys?: Jwk[] }>(context, discovery.jwks_uri, true)).keys ?? []);
  const valid = keys.some((key) => {
    try {
      return verify(algorithm.hash, Buffer.from(`${head}.${body}`), {
        key: createPublicKey({ key, format: "jwk" }),
        ...(algorithm.type === "EC" ? { dsaEncoding: "ieee-p1363" as const } : {}),
        ...(algorithm.pss ? { padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST } : {}),
      }, Buffer.from(signature, "base64url"));
    } catch { return false; }
  });
  if (!valid) throw providerError("TOKEN_SIGNATURE");
  const now = context.now().getTime() / 1000;
  const audience = ([] as unknown[]).concat(claims["aud"]);
  if (claims["iss"] !== discovery.issuer) throw providerError("TOKEN_ISSUER");
  if (!audience.includes(clientId) || (audience.length > 1 && claims["azp"] !== clientId)) throw providerError("TOKEN_AUDIENCE");
  if (typeof claims["exp"] !== "number" || claims["exp"] < now - 60 || (typeof claims["iat"] === "number" && claims["iat"] > now + 300)) throw providerError("TOKEN_EXPIRED");
  if (claims["nonce"] !== nonce) throw providerError("TOKEN_NONCE");
  if (typeof claims["sub"] !== "string" || !claims["sub"] || claims["sub"].length > 512) throw providerError("TOKEN_SUBJECT");
  return claims;
}

/** "groups", or a path such as "realm_access.roles". The exact name wins: some providers use addresses as names. */
export function readClaim(claims: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(claims, name)) return claims[name];
  return name.split(".").reduce<unknown>((value, key) => (value && typeof value === "object" && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined), claims);
}
const words = (value: unknown): string[] | undefined =>
  value === undefined || value === null ? undefined : ([] as unknown[]).concat(value).filter((item): item is string | number => typeof item === "string" || typeof item === "number").map(String).slice(0, 1_000);

// ─── One sign-in, from the button to the account ─────────────────────────────

/** Kept by the browser in one encrypted cookie: only the browser that started can finish. */
export interface OidcFlow { kind: "FLOW"; connectorId: string; state: string; nonce: string; verifier: string; purpose: "SIGN_IN" | "TEST"; expiresAt: number }
/** The identity is proven, an account with the same address exists: its password is asked once. */
export interface OidcLink { kind: "LINK"; connectorId: string; subject: string; email: string; expiresAt: number }
export const FLOW_SECONDS = 600;
export const sealFlow = (context: V2Context, value: OidcFlow | OidcLink) => encryptServerSecret(JSON.stringify(value), context.config.sessionSecret);
export function openFlow<K extends "FLOW" | "LINK">(context: V2Context, sealed: string | undefined, kind: K): Extract<OidcFlow | OidcLink, { kind: K }> {
  try {
    const value = JSON.parse(decryptServerSecret(sealed ?? "", context.config.sessionSecret)) as OidcFlow | OidcLink;
    if (value.kind === kind && value.expiresAt > context.now().getTime()) return value as Extract<OidcFlow | OidcLink, { kind: K }>;
  } catch { /* same answer below */ }
  throw new V2DomainError("OIDC_FLOW_EXPIRED", "This sign-in has expired, start again", 400);
}

export async function startFlow(context: V2Context, connectorId: string, purpose: OidcFlow["purpose"]): Promise<{ url: string; cookie: string }> {
  const connector = await getConnector(context, connectorId);
  if (!connector.enabled && purpose !== "TEST") throw new V2DomainError("OIDC_UNKNOWN", "Unknown connector", 404);
  const discovery = await discover(context, connector);
  const flow: OidcFlow = { kind: "FLOW", connectorId, purpose, state: randomOpaqueToken(), nonce: randomOpaqueToken(), verifier: randomBytes(48).toString("base64url"), expiresAt: context.now().getTime() + FLOW_SECONDS * 1000 };
  const url = new URL(discovery.authorization_endpoint);
  for (const [key, value] of Object.entries({
    client_id: connector.clientId, redirect_uri: redirectUri(context), response_type: "code", scope: [...new Set(["openid", ...connector.scopes.split(/\s+/u).filter(Boolean)])].join(" "),
    state: flow.state, nonce: flow.nonce, code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"), code_challenge_method: "S256",
  })) url.searchParams.set(key, value);
  return { url: url.toString(), cookie: sealFlow(context, flow) };
}

export async function finishFlow(context: V2Context, flow: OidcFlow, query: { code?: string | undefined; state?: string | undefined; error?: string | undefined }): Promise<{ connector: OidcConnectorV2; identity: OidcIdentity }> {
  if (query.state !== flow.state) throw new V2DomainError("OIDC_FLOW_EXPIRED", "This sign-in has expired, start again", 400);
  if (query.error || !query.code) throw new V2DomainError(query.error === "access_denied" ? "OIDC_CANCELLED" : "OIDC_PROVIDER_FAILED", "The provider refused the sign-in", 403);
  const connector = await getConnector(context, flow.connectorId);
  const discovery = await discover(context, connector);
  const stored = await context.repository.getSetting<{ encrypted: string }>(secretKey(connector.id));
  const secret = stored?.encrypted ? decryptServerSecret(stored.encrypted, context.config.sessionSecret) : undefined;
  const methods = discovery.token_endpoint_auth_methods_supported ?? ["client_secret_basic"];
  const basic = secret !== undefined && methods.includes("client_secret_basic");
  const tokens = await fetchJson(context, discovery.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", ...(basic ? { authorization: `Basic ${Buffer.from(`${encodeURIComponent(connector.clientId)}:${encodeURIComponent(secret)}`).toString("base64")}` } : {}) },
    body: new URLSearchParams({ grant_type: "authorization_code", code: query.code, redirect_uri: redirectUri(context), code_verifier: flow.verifier, ...(basic ? {} : { client_id: connector.clientId, ...(secret === undefined ? {} : { client_secret: secret }) }) }).toString(),
  });
  let claims = await verifyIdToken(context, discovery, connector.clientId, flow.nonce, tokens["id_token"]);
  const missing = [connector.fields.email, connector.fields.name, connector.fields.groups].some((name) => name && readClaim(claims, name) === undefined);
  if (missing && discovery.userinfo_endpoint && typeof tokens["access_token"] === "string") {
    const more: Record<string, unknown> = await fetchJson(context, discovery.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens["access_token"]}`, accept: "application/json" } }).catch(() => ({}));
    // The signed token wins, and the answer must be about the same person.
    if (more["sub"] === claims["sub"]) claims = { ...more, ...claims };
  }
  const email = words(readClaim(claims, connector.fields.email))?.[0]?.trim().toLowerCase();
  const name = words(readClaim(claims, connector.fields.name))?.[0]?.trim().slice(0, 120);
  const groups = connector.fields.groups ? words(readClaim(claims, connector.fields.groups)) : undefined;
  const verified = claims["email_verified"];
  const identity: OidcIdentity = {
    subject: claims["sub"] as string, claims,
    ...(email && /^[^\s@]+@[^\s@]+$/u.test(email) && email.length <= 320 ? { email } : {}),
    ...(verified === undefined ? {} : { emailVerified: verified === true || verified === "true" }),
    ...(name ? { name } : {}), ...(groups ? { groups } : {}),
  };
  const now = context.now().toISOString();
  await putConnector(context, {
    ...(await getConnector(context, connector.id)), lastSuccessAt: now,
    receivedFields: Object.keys(claims).filter((key) => !["iss", "aud", "exp", "iat", "nbf", "nonce", "azp", "at_hash", "c_hash", "jti", "sid", "typ"].includes(key)).sort().slice(0, 100),
    seenGroups: [...new Set([...(connector.seenGroups ?? []), ...(groups ?? [])])].slice(-300),
  });
  return { connector, identity };
}

export type SignInResult = { kind: "USER"; user: UserV2 } | { kind: "LINK"; link: OidcLink } | { kind: "PENDING" };

/** The account is found by the provider's unique identifier, never by the address alone: an address can be given to somebody else. */
export async function signInWithIdentity(context: V2Context, connector: OidcConnectorV2, identity: OidcIdentity): Promise<SignInResult> {
  const id = identityId(connector.id, identity.subject);
  const known = (await context.repository.getRecord<ExternalIdentityV2>(RECORD.externalIdentity, id))?.data;
  const owner = known && (await context.repository.getRecord<UserV2>(RECORD.user, known.userId))?.data;
  if (known && owner && owner.status !== "DELETED") {
    assertUsable(context, owner);
    await putIdentity(context, { ...known, lastSignInAt: context.now().toISOString() });
    return { kind: "USER", user: await refreshFromIdentity(context, owner, identity) };
  }
  const { email } = identity;
  if (!email) throw new V2DomainError("OIDC_EMAIL_MISSING", "The provider gave no e-mail address", 403);
  const decision = await decideForAddress(context, email, identity);
  // Only the connector named by the domain's card may speak for its addresses, and only for a proven domain or address.
  if (decision.signIn === "PASSWORD" || decision.connectorId !== connector.id) throw new V2DomainError("OIDC_DOMAIN_NOT_ALLOWED", "This address does not sign in with this connector", 403);
  if (identity.emailVerified === false || (!decision.domainProven && identity.emailVerified !== true)) throw new V2DomainError("OIDC_EMAIL_UNVERIFIED", "The provider has not verified this address", 403);
  if ((await accountsWith(context, email)).length)
    return { kind: "LINK", link: { kind: "LINK", connectorId: connector.id, subject: identity.subject, email, expiresAt: context.now().getTime() + FLOW_SECONDS * 1000 } };
  await noteSkipped(context, "SYSTEM", decision);
  if (decision.outcome === "INVITE" || decision.outcome === "REFUSED") throw new V2DomainError(decision.outcome === "INVITE" ? "OIDC_INVITE_ONLY" : "OIDC_REFUSED", "No account can be opened for this address", 403);
  const now = context.now().toISOString();
  const signup: PendingSignupV2 = {
    id: requestId(email), email, displayName: identity.name || email.split("@")[0]!, domainId: decision.domainId, createdAt: now,
    // Nobody knows this password: the account only opens through the provider.
    passwordHash: await hashPasswordV2(randomOpaqueToken()),
    external: { connectorId: connector.id, subject: identity.subject },
    decision: { accountTypeId: decision.accountTypeId, ...(decision.exceptionId ? { exceptionId: decision.exceptionId } : {}), ...(decision.expiresInDays ? { expiresInDays: decision.expiresInDays } : {}) },
  };
  if (decision.outcome === "AUTO") return { kind: "USER", user: await getUser(context, (await openAccount(context, "SYSTEM", signup, decision)).id) };
  await context.repository.putRecord(RECORD.signup, signup.id, signup, { status: "PENDING", createdAt: now, updatedAt: now });
  await writeAudit(context, "SYSTEM", "signup.request", "signup", signup.id, { domainId: decision.domainId });
  await raiseAlert(context, "SIGNUP_REQUEST", signup.id, later("{displayName} demande un compte", { displayName: signup.displayName }), later("Adresse : {email}", { email: signup.email }));
  return { kind: "PENDING" };
}

const accountsWith = async (context: V2Context, email: string) =>
  (await context.repository.listRecords<UserV2>(RECORD.user)).map((record) => record.data).filter((user) => user.email === email && user.status !== "DELETED");
function assertUsable(context: V2Context, user: UserV2) {
  if (user.status !== "ACTIVE" || isAccountExpired(user, context.now())) throw new V2DomainError("OIDC_ACCOUNT_CLOSED", "This account is disabled or expired", 403);
}
async function putIdentity(context: V2Context, identity: ExternalIdentityV2) {
  await context.repository.putRecord(RECORD.externalIdentity, identity.id, identity, { ownerId: identity.userId, status: "ACTIVE", createdAt: identity.linkedAt, updatedAt: identity.lastSignInAt });
}
export async function linkIdentity(context: V2Context, userId: string, { connectorId, subject }: ExternalIdentityRef) {
  const now = context.now().toISOString();
  await putIdentity(context, { id: identityId(connectorId, subject), connectorId, subject, userId, linkedAt: now, lastSignInAt: now });
}

/** The existing account whose password was just given. Its owner then signs in either way, as the domain allows. */
export async function findAccountToLink(context: V2Context, link: OidcLink, password: string): Promise<UserV2> {
  const connector = await getConnector(context, link.connectorId);
  for (const user of connector.enabled ? await accountsWith(context, link.email) : [])
    if (!user.passwordless && (await verifyPasswordV2(password, user.passwordHash))) { assertUsable(context, user); return user; }
  throw new V2DomainError("INVALID_CREDENTIALS", "Invalid username or password", 401);
}
export async function confirmLink(context: V2Context, link: OidcLink, user: UserV2): Promise<UserV2> {
  const now = context.now().toISOString();
  const updated: UserV2 = { ...user, emailVerifiedAt: user.emailVerifiedAt ?? now, updatedAt: now };
  await context.repository.transaction(async () => {
    await linkIdentity(context, user.id, link);
    await putUserKeepingBalances(context, updated);
    await writeAudit(context, user.id, "user.oidc_link", "user", user.id, { connectorId: link.connectorId });
  });
  return updated;
}

/** Profile given by the domain: it follows the groups at each sign-in, unless an administrator chose it. */
async function refreshFromIdentity(context: V2Context, user: UserV2, identity: OidcIdentity): Promise<UserV2> {
  if (user.profileSource !== "DOMAIN" || !user.email || user.role !== "USER") return user;
  const decision = await decideForAddress(context, user.email, identity);
  await noteSkipped(context, user.id, decision);
  const { domainExceptionId: _previous, ...rest } = user;
  const accountTypeId = decision.profileSync === "ALWAYS" && decision.domainId === user.domainId ? decision.accountTypeId : user.accountTypeId;
  if (accountTypeId === user.accountTypeId && decision.exceptionId === user.domainExceptionId) return user;
  if ((await getAccountType(context, accountTypeId)).role !== "USER") return user;
  const updated: UserV2 = { ...rest, accountTypeId, ...(decision.exceptionId ? { domainExceptionId: decision.exceptionId } : {}), updatedAt: context.now().toISOString() };
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, updated);
    if (accountTypeId !== user.accountTypeId) await writeAudit(context, "SYSTEM", "user.domain_profile", "user", user.id, { from: user.accountTypeId, to: accountTypeId, ...(decision.exceptionLabel ? { exception: decision.exceptionLabel } : {}) });
  });
  return updated;
}
async function noteSkipped(context: V2Context, actorId: string, decision: DomainDecision) {
  if (decision.skipped.length) await writeAudit(context, actorId, "domain.exception_skipped", "domain", decision.domainId, { exceptions: decision.skipped });
}
