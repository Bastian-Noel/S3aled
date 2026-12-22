import { existsSync, rmSync } from "node:fs";
import { relative, resolve } from "node:path";

const root = process.cwd();

const targets = [
  ".turbo",
  ".playwright-cli",
  "tmp",
  ".s3aled-dev.log",
  "tmp-api-dev-current.err.log",
  "tmp-api-dev-current.log",
  "tmp-api-dev.err.log",
  "tmp-api-dev.log",
  "tmp-s3aled-live.err.log",
  "tmp-s3aled-live.out.log",
  "tmp-web-dev-current.err.log",
  "tmp-web-dev-current.log",
  "tmp-web-dev.err.log",
  "tmp-web-dev.log",
  "data/dev-server.log",
  "data/verification-screens",
  "apps/api/dist",
  "apps/web/dist",
  "packages/auth/dist",
  "packages/config/dist",
  "packages/contracts/dist",
  "packages/client-core/dist",
  "packages/crypto/dist",
  "packages/db/dist",
  "packages/domain/dist",
  "packages/download-client/dist",
  "packages/observability/dist",
  "packages/storage/dist",
  "packages/testkit/dist",
  "packages/upload-client/dist",
];

let removed = 0;
for (const target of targets) {
  const path = resolve(root, target);
  const pathFromRoot = relative(root, path);
  if (pathFromRoot.startsWith("..") || pathFromRoot === "") {
    throw new Error(`Refusing to clean an unsafe path: ${path}`);
  }
  if (existsSync(path)) {
    rmSync(path, { recursive: true, force: true });
    removed += 1;
  }
}

console.info(`Removed ${removed} generated artifact paths.`);
console.info("The active local database, backups, and source references were preserved.");
