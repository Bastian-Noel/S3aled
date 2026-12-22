import { loadServerConfig } from "../packages/config/dist/index.js";
import {
  PostgresUploadRepository,
  SqliteUploadRepository,
} from "../packages/db/dist/index.js";
import { S3ObjectStorage } from "../packages/storage/dist/index.js";
import { existsSync, readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

loadDotEnvIfPresent();

const config = loadServerConfig(process.env);
if (config.databaseDriver === "sqlite") {
  mkdirSync(dirname(config.sqlitePath), { recursive: true });
}
const repository =
  config.databaseDriver === "postgresql"
    ? new PostgresUploadRepository(required(config.databaseUrl, "DATABASE_URL"))
    : new SqliteUploadRepository(config.sqlitePath);

if (config.databaseDriver === "postgresql") {
  await (repository as PostgresUploadRepository).migrate();
}

const storage = new S3ObjectStorage({
  endpoint: required(config.s3Endpoint, "S3_ENDPOINT"),
  region: config.s3Region,
  bucket: required(config.s3Bucket, "S3_BUCKET"),
  accessKeyId: required(config.s3AccessKeyId, "S3_ACCESS_KEY_ID"),
  secretAccessKey: required(config.s3SecretAccessKey, "S3_SECRET_ACCESS_KEY"),
  forcePathStyle: config.s3ForcePathStyle,
});

const users = "listUsers" in repository ? await repository.listUsers() : [];
// R2 is treated as disposable storage: the database is the source of truth for objects that should remain.
const activeObjectKeys = new Set<string>();

for (const user of users) {
  for (const file of await repository.listFiles(user.id)) {
    if (file.status === "PENDING" || file.status === "AVAILABLE") {
      activeObjectKeys.add(file.objectKey);
    }
  }
}

const objects = await storage.listObjects();
const deletedObjectKeys: string[] = [];

for (const object of objects) {
  if (activeObjectKeys.has(object.objectKey)) continue;
  await storage.deleteObject({ objectKey: object.objectKey });
  deletedObjectKeys.push(object.objectKey);
}

if ("close" in repository && typeof repository.close === "function") {
  await repository.close();
}

console.log(
  JSON.stringify(
    {
      scannedObjects: objects.length,
      referencedObjects: activeObjectKeys.size,
      deletedObjects: deletedObjectKeys.length,
      deletedObjectKeys,
    },
    null,
    2,
  ),
);

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function loadDotEnvIfPresent(): void {
  const path = [resolve(".env"), resolve("../..", ".env")].find((candidate) =>
    existsSync(candidate),
  );
  if (!path) return;
  const content = readFileSync(path, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    process.env[trimmed.slice(0, separator)] ??= trimmed.slice(separator + 1);
  }
}
