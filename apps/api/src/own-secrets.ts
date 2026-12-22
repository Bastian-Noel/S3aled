import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NAMES = ["SESSION_SECRET", "TOKEN_PEPPER"] as const;

/**
 * An installation that names no secret gets its own, kept in its data folder. Never replaced: with other secrets, the
 * links and passwords already in the database would stop working.
 */
export function useOwnSecrets(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== "production" || !env.DATA_DIR || NAMES.every((name) => env[name])) return;
  const file = join(env.DATA_DIR, "secrets.json");
  if (!existsSync(file)) {
    if (NAMES.some((name) => env[name])) throw new Error(`Give both ${NAMES.join(" and ")}, or none of them.`);
    if (existsSync(env.SQLITE_PATH || join(env.DATA_DIR, "application.sqlite")))
      throw new Error(`The database exists but its secrets are missing. Put back ${file}, or give ${NAMES.join(" and ")}.`);
    mkdirSync(env.DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify(Object.fromEntries(NAMES.map((name) => [name, randomBytes(32).toString("hex")])), null, 2), { mode: 0o600, flag: "wx" });
  }
  const stored = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  for (const name of NAMES) env[name] ||= stored[name];
}
