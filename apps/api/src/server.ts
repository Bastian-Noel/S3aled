import { loadServerConfig } from "@s3aled/config";
import { buildV2App } from "./v2/app.js";
import { useOwnSecrets } from "./own-secrets.js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Load local flags (including DEV_MODE) before the immutable server config is
// built. A development watcher restart is therefore enough to apply them.
loadDotEnvIfPresent();
useOwnSecrets(process.env);

const config = loadServerConfig(process.env);
const app = await buildV2App({ config });

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

try {
  await app.listen({ port, host });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  // Most often S3aled itself, opened twice.
  process.stderr.write(`\n  Port ${port} is already used. S3aled may already be running: ${config.appOrigin}\n  Otherwise, choose another port: PORT and PUBLIC_URL in the .env file.\n\n`);
  process.exit(1);
}

const site = new URL(config.appOrigin);
if (config.nodeEnv === "production") {
  process.stdout.write(`\n  S3aled: ${config.appOrigin}\n`);
  if (site.protocol === "http:" && !["localhost", "127.0.0.1"].includes(site.hostname))
    process.stdout.write("  Warning: outside this computer, browsers need https:// to encrypt files. See docs/en/install.md\n");
}

function loadDotEnvIfPresent(): void {
  const path = [resolve(".env"), resolve("../..", ".env")].find((candidate) => existsSync(candidate));
  if (!path) return;

  const content = readFileSync(path, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separator = trimmed.indexOf("=");
    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator);
    const value = trimmed.slice(separator + 1);
    process.env[key] ??= value;
  }
}
