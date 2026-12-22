/** Second step of a password sign-in: a six-digit code from an app (TOTP, RFC 6238), or one of the recovery codes. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { UserV2 } from "@s3aled/domain";
import { V2DomainError } from "@s3aled/domain";
import { decryptServerSecret, encryptServerSecret, hashOpaqueToken } from "@s3aled/auth";
import { getSettings, getUser, putUserKeepingBalances, RECORD, writeAudit, type V2Context } from "./core.js";

const STEP_SECONDS = 30;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(bytes: Buffer): string {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/gu) ?? []).map((chunk) => ALPHABET[Number.parseInt(chunk.padEnd(5, "0"), 2)]).join("");
}
export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest.at(-1)! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** The step this code belongs to, one step of clock difference allowed. */
function matchingStep(context: V2Context, sealed: string, code: string): number | undefined {
  const secret = Buffer.from(decryptServerSecret(sealed, context.config.sessionSecret), "base64url");
  const now = Math.floor(context.now().getTime() / 1000 / STEP_SECONDS);
  return [now, now - 1, now + 1].find((step) => timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code)));
}
const clean = (code: string) => code.replace(/[\s-]/gu, "").toUpperCase();
const hashRecovery = (context: V2Context, code: string) => hashOpaqueToken(`2fa:${code}`, context.config.tokenPepper);
const wrongCode = () => new V2DomainError("TWO_FACTOR_INVALID", "This code is wrong or already used", 401);

export async function startTwoFactor(context: V2Context, userId: string) {
  const secret = randomBytes(20);
  const user = await getUser(context, userId);
  if (user.passwordless) throw new V2DomainError("PASSWORDLESS_ACCOUNT", "The identity provider protects this sign-in", 409);
  if (user.twoFactor) throw new V2DomainError("TWO_FACTOR_ACTIVE", "Two-step sign-in is already on", 409);
  await context.repository.transaction(() => putUserKeepingBalances(context, { ...user, twoFactorPending: encryptServerSecret(secret.toString("base64url"), context.config.sessionSecret), updatedAt: context.now().toISOString() }));
  const { branding } = await getSettings(context);
  const encoded = base32(secret);
  const name = branding.appName.replaceAll(":", " ");
  return { secret: encoded, uri: `otpauth://totp/${encodeURIComponent(name)}:${encodeURIComponent(user.username)}?secret=${encoded}&issuer=${encodeURIComponent(name)}` };
}

export async function confirmTwoFactor(context: V2Context, userId: string, code: string) {
  const user = await getUser(context, userId);
  const digits = clean(code);
  const step = user.twoFactorPending && /^\d{6}$/u.test(digits) ? matchingStep(context, user.twoFactorPending, digits) : undefined;
  if (step === undefined) throw wrongCode();
  const recoveryCodes = Array.from({ length: 8 }, () => base32(randomBytes(10)).match(/.{4}/gu)!.join("-"));
  const { twoFactorPending: secret, ...rest } = user;
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, { ...rest, twoFactor: { secret: secret!, lastStep: step, recoveryHashes: recoveryCodes.map((item) => hashRecovery(context, clean(item))), enabledAt: context.now().toISOString() }, updatedAt: context.now().toISOString() });
    await writeAudit(context, userId, "user.two_factor_on", "user", userId);
  });
  return { recoveryCodes };
}

/** Each code works once: the step used is remembered, a recovery code is removed. */
export async function assertSecondStep(context: V2Context, user: UserV2, code: string | undefined): Promise<void> {
  if (!user.twoFactor) return;
  if (!code) throw new V2DomainError("TWO_FACTOR_REQUIRED", "A second-step code is required", 401);
  const value = clean(code);
  const accepted = await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, user.id);
    const current = await getUser(context, user.id);
    const factor = current.twoFactor;
    if (!factor) return true;
    let next: typeof factor | undefined;
    if (/^\d{6}$/u.test(value)) {
      const step = matchingStep(context, factor.secret, value);
      if (step !== undefined && step > factor.lastStep) next = { ...factor, lastStep: step };
    } else {
      const hash = hashRecovery(context, value);
      if (factor.recoveryHashes.includes(hash)) next = { ...factor, recoveryHashes: factor.recoveryHashes.filter((item) => item !== hash) };
    }
    if (!next) return false;
    await putUserKeepingBalances(context, { ...current, twoFactor: next });
    return true;
  });
  if (!accepted) throw wrongCode();
}

export async function disableTwoFactor(context: V2Context, actorId: string, userId: string) {
  const { twoFactor: _factor, twoFactorPending: _pending, ...user } = await getUser(context, userId);
  await context.repository.transaction(async () => {
    await putUserKeepingBalances(context, { ...user, updatedAt: context.now().toISOString() });
    await writeAudit(context, actorId, "user.two_factor_off", "user", userId);
  });
}
