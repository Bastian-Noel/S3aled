import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const envPath = resolve(root, ".env");
const examplePath = resolve(root, ".env.example");

if (!existsSync(examplePath)) {
  throw new Error(
    ".env.example is missing. Restore it before running local setup.",
  );
}

if (!existsSync(envPath)) {
  copyFileSync(examplePath, envPath);
  console.info("Created .env from .env.example.");
} else {
  console.info(".env already exists. Kept it unchanged.");
}

mkdirSync(resolve(root, "apps/api/data"), { recursive: true });
console.info("Created the local API data directory.");

console.info("");
console.info("Next commands:");
console.info("  pnpm install");
console.info(
  "  docker compose -f infra/docker-compose.yml up -d minio minio-init",
);
console.info("  pnpm dev");
console.info("");
console.info("Local URLs:");
console.info("  Web: http://localhost:5173");
console.info("  API: http://localhost:3000");
console.info("  MinIO console: http://localhost:9001");
