import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(path: string): Record<string, string> {
  const content = readFileSync(path, "utf8");
  const entries: Record<string, string> = {};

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
    entries[key] = value;
  }

  return entries;
}

const env = { ...process.env, ...loadEnvFile(resolve(".env")) };

const required = [
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
] as const;

for (const key of required) {
  if (!env[key]) {
    throw new Error(`Missing ${key}`);
  }
}

const bucket = env.S3_BUCKET;
const key = `diagnostics/presigned-url-check-${Date.now()}.txt`;
const body = "s3aled-r2-check\n";

const client = new S3Client({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
});

console.info("1/5 Listing bucket prefix...");
await client.send(
  new ListObjectsV2Command({
    Bucket: bucket,
    Prefix: "diagnostics/",
    MaxKeys: 1,
  }),
);

console.info("2/5 Creating presigned PUT URL...");
const putUrl = await getSignedUrl(
  client,
  new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: "text/plain",
  }),
  { expiresIn: Number(env.PRESIGNED_URL_TTL_SECONDS ?? 1800) },
);

const putResponse = await fetch(putUrl, {
  method: "PUT",
  headers: {
    "content-type": "text/plain",
  },
  body,
});

if (!putResponse.ok) {
  throw new Error(`Presigned PUT failed: ${putResponse.status} ${putResponse.statusText}`);
}

console.info("3/5 Reading object metadata with HeadObject...");
const head = await client.send(
  new HeadObjectCommand({
    Bucket: bucket,
    Key: key,
  }),
);

if (head.ContentLength !== body.length) {
  throw new Error(`Unexpected object size: ${head.ContentLength}`);
}

console.info("4/5 Creating presigned GET URL...");
const getUrl = await getSignedUrl(
  client,
  new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }),
  { expiresIn: Number(env.PRESIGNED_URL_TTL_SECONDS ?? 1800) },
);

const getResponse = await fetch(getUrl);
if (!getResponse.ok) {
  throw new Error(`Presigned GET failed: ${getResponse.status} ${getResponse.statusText}`);
}

const downloaded = await getResponse.text();
if (downloaded !== body) {
  throw new Error("Downloaded content did not match uploaded content");
}

console.info("5/5 Cleaning diagnostic object...");
try {
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  );
  console.info("Cleanup succeeded.");
} catch (error) {
  console.warn("Cleanup failed. Delete the diagnostic object manually if it remains.");
  console.warn(error);
}

console.info("R2 access check passed.");
