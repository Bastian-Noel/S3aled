#!/usr/bin/env node
/**
 * Opens an encrypted backup with the private key kept by the administrator.
 * node scripts/restore-backup.mjs <file.backup> <key.pem> <restored.sqlite>
 * Never overwrites a file: stop the server, move the current database away, then put the restored one in its place.
 */
import { constants, createDecipheriv, privateDecrypt } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { open, readFile, rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";

const [file, keyFile, output] = process.argv.slice(2);
const stop = (message) => { console.error(message); process.exit(1); };
if (!file || !keyFile || !output) stop("Usage: node restore-backup.mjs <file.backup> <key.pem> <restored.sqlite>");
if (existsSync(output)) stop(`${output} already exists: choose another name.`);

const handle = await open(file, "r");
const { size } = await handle.stat();
const start = Buffer.alloc(Math.min(size, 8192));
await handle.read(start, 0, start.length, 0);
const firstLine = start.indexOf(10);
const headerEnd = start.indexOf(10, firstLine + 1) + 1;
if (start.subarray(0, firstLine).toString() !== "S3ALED-BACKUP-1" || headerEnd <= 0) stop("This file is not a S3aled backup.");
const tag = Buffer.alloc(16);
await handle.read(tag, 0, 16, size - 16);
await handle.close();

const header = JSON.parse(start.subarray(firstLine + 1, headerEnd).toString());
let key;
try {
  key = privateDecrypt({ key: await readFile(keyFile), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(header.key, "base64"));
} catch {
  stop(`This key does not open this backup (expected key: ${header.fingerprint}).`);
}
const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(header.iv, "base64"));
decipher.setAAD(start.subarray(0, headerEnd));
decipher.setAuthTag(tag);
const partial = `${output}.partial`;
try {
  await pipeline(createReadStream(file, { start: headerEnd, end: size - 17 }), decipher, createWriteStream(partial, { mode: 0o600 }));
  const database = new DatabaseSync(partial);
  const check = database.prepare("PRAGMA integrity_check").get();
  database.close();
  if (check.integrity_check !== "ok") throw new Error("integrity");
  await rename(partial, output);
} catch {
  await rm(partial, { force: true });
  stop("The backup is damaged or was changed: nothing was restored.");
}
console.log(`Database of ${header.createdAt} restored in ${output}.`);
