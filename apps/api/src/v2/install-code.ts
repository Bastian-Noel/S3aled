/**
 * Creating the first superadministrator requires a code shown in the server console: whoever reaches a fresh
 * installation from the network cannot take it over. Only its hash is stored, it changes at every start and is
 * destroyed by its first use.
 */
import { randomInt } from "node:crypto";
import { hashOpaqueToken, verifyOpaqueToken } from "@s3aled/auth";
import { V2DomainError } from "@s3aled/domain";
import { isBootstrapRequired, type V2Context } from "./core.js";

const KEY = "install:code";
/** No letter or digit that can be mistaken for another one. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const normalize = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/gu, "");

/** A new code when the installation still has no account, nothing otherwise. */
export async function prepareInstallCode(context: V2Context): Promise<string | undefined> {
  if (!(await isBootstrapRequired(context))) return undefined;
  const raw = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  await context.repository.putSetting(KEY, { hash: hashOpaqueToken(raw, context.config.tokenPepper) });
  return raw.match(/.{4}/gu)!.join("-");
}

/** Checks the code and destroys it. Inside the transaction creating the account: a refused creation keeps the code. */
export async function consumeInstallCode(context: V2Context, code: string): Promise<void> {
  const stored = await context.repository.getSetting<{ hash: string } | null>(KEY);
  if (!stored?.hash || !verifyOpaqueToken(normalize(code), stored.hash, context.config.tokenPepper))
    throw new V2DomainError("INSTALL_CODE_INVALID", "The installation code is not valid", 403);
  await context.repository.putSetting(KEY, null);
}

/** Straight to the console, whatever the log level: without it the installation cannot be finished. */
export function printInstallCode(code: string, site: string): void {
  process.stdout.write(`\n  Installation code: ${code}\n  Creates the first account: ${site}/admin#code=${code}\n  It changes at every start.\n\n`);
}
