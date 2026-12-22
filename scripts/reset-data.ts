/**
 * reset-data.ts
 *
 * Wipes:
 *  1. All credit ledger entries, credit holds, credit alerts
 *  2. creditBalanceMicros + creditReservedMicros → 0 on every user
 *  3. All activity history records (audit, sessions, uploads, files,
 *     transfers, downloads, file requests, submissions, guest passes,
 *     notifications, cost estimates, limit requests, profile automation events)
 *  4. Every object currently stored in the configured R2/S3 bucket
 *
 * Run:  pnpm tsx scripts/reset-data.ts
 *
 * The script is intentionally destructive. It prints a summary when done.
 */

import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

// ── env loading (same pattern as verify-r2-access.ts) ────────────────────────

function loadDotEnv(): void {
  const candidates = [resolve(".env"), resolve("../..", ".env")];
  const path = candidates.find((p) => existsSync(p));
  if (!path) return;
  const content = readFileSync(path, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const sep = trimmed.indexOf("=");
    if (sep === -1) continue;
    process.env[trimmed.slice(0, sep)] ??= trimmed.slice(sep + 1);
  }
}

loadDotEnv();

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Missing env var: ${name}`);
  return value;
}

const databaseDriver = process.env.DATABASE_DRIVER ?? "sqlite";

// ── RECORD TYPE CONSTANTS (mirrors core.ts RECORD) ───────────────────────────

const HISTORY_TYPES = [
  "audit",
  "session",
  "password_reset",
  "cost_estimate",
  "credit_hold",
  "credit_ledger",
  "credit_alert",
  "upload",
  "file",
  "transfer",
  "download",
  "file_request",
  "file_request_submission",
  "guest_pass",
  "notification",
  "limit_request",
  "profile_automation_event",
] as const;

// ── SQLITE PATH ───────────────────────────────────────────────────────────────

// SQLITE_PATH in .env is relative to the apps/api working directory.
// When running from the workspace root we need to resolve it against apps/api,
// then also try the workspace root so both invocation styles work.
function resolveSqlitePath(): string {
  const configured = process.env.SQLITE_PATH ?? "./data/application.sqlite";
  // Absolute path → use as-is.
  if (configured.startsWith("/") || /^[A-Za-z]:/.test(configured)) {
    return configured;
  }
  // Try relative to apps/api first (where the API server runs), then workspace root.
  const fromApi = resolve("apps/api", configured);
  if (existsSync(fromApi)) return fromApi;
  return resolve(configured);
}

const sqlitePath = resolveSqlitePath();

// ── STEP 1 + 2 : reset credits & wipe history records ───────────────────────

let dbStats: { usersPatched: number; rowsDeleted: Record<string, number> } = {
  usersPatched: 0,
  rowsDeleted: {},
};

if (databaseDriver === "sqlite") {
  if (!existsSync(sqlitePath)) {
    console.log("SQLite database not found at", sqlitePath, "– skipping DB step.");
  } else {
    console.log("Opening SQLite database:", sqlitePath);
    const db = new DatabaseSync(sqlitePath);

    db.exec("BEGIN IMMEDIATE");
    try {
      // 1. Zero out credits on every user
      const patchResult = db
        .prepare(
          `UPDATE v2_records
           SET data_json = json_patch(data_json, '{"creditBalanceMicros":0,"creditReservedMicros":0}'),
               updated_at = ?
           WHERE record_type = 'user'`,
        )
        .run(new Date().toISOString()) as { changes: number };
      dbStats.usersPatched = patchResult.changes;

      // 2. Delete all history / transactional record types
      for (const rtype of HISTORY_TYPES) {
        const result = db
          .prepare("DELETE FROM v2_records WHERE record_type = ?")
          .run(rtype) as { changes: number };
        dbStats.rowsDeleted[rtype] = result.changes;
      }

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    } finally {
      db.close();
    }
  }
} else if (databaseDriver === "postgresql") {
  // For PostgreSQL, print the equivalent SQL so it can be run manually or via psql.
  console.warn(
    "⚠  PostgreSQL detected. Automatic reset for Postgres is not implemented in this script.",
  );
  console.warn("   Run the following SQL against your database manually:");
  console.warn(
    `\n   UPDATE v2_records SET data_json = data_json || '{"creditBalanceMicros":0,"creditReservedMicros":0}'::jsonb, updated_at = now() WHERE record_type = 'user';`,
  );
  for (const rtype of HISTORY_TYPES) {
    console.warn(`   DELETE FROM v2_records WHERE record_type = '${rtype}';`);
  }
  console.warn("");
} else {
  console.warn("Unknown DATABASE_DRIVER:", databaseDriver, "– skipping DB step.");
}

// ── STEP 3 : wipe all R2/S3 objects ─────────────────────────────────────────

const endpoint = required(process.env.S3_ENDPOINT, "S3_ENDPOINT");
const bucket = required(process.env.S3_BUCKET, "S3_BUCKET");
const region = process.env.S3_REGION ?? "auto";
const accessKeyId = required(process.env.S3_ACCESS_KEY_ID, "S3_ACCESS_KEY_ID");
const secretAccessKey = required(
  process.env.S3_SECRET_ACCESS_KEY,
  "S3_SECRET_ACCESS_KEY",
);
const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === "true";

const client = new S3Client({
  endpoint,
  region,
  forcePathStyle,
  credentials: { accessKeyId, secretAccessKey },
});

console.log(`\nListing objects in bucket "${bucket}"…`);

let totalDeleted = 0;
let continuationToken: string | undefined;

do {
  const listResp = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      ContinuationToken: continuationToken,
    }),
  );

  const objects = listResp.Contents ?? [];
  if (objects.length > 0) {
    const deleteResp = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: objects.map((o) => ({ Key: o.Key! })),
          Quiet: true,
        },
      }),
    );
    const errors = deleteResp.Errors ?? [];
    if (errors.length > 0) {
      console.error("Some objects failed to delete:", errors);
    }
    totalDeleted += objects.length - errors.length;
  }

  continuationToken = listResp.IsTruncated
    ? listResp.NextContinuationToken
    : undefined;
} while (continuationToken);

// ── Summary ───────────────────────────────────────────────────────────────────

console.log("\n✅  Reset complete\n");

if (databaseDriver === "sqlite") {
  console.log(`  Users with credits zeroed : ${dbStats.usersPatched}`);
  console.log("  Records deleted by type:");
  for (const [type, count] of Object.entries(dbStats.rowsDeleted)) {
    if (count > 0) console.log(`    ${type.padEnd(35)} ${count}`);
  }
}

console.log(`\n  R2 objects deleted        : ${totalDeleted}`);
