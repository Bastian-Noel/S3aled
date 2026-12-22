import { z } from "zod";

const serverConfigSchema = z.object({
  nodeEnv: z.enum(["development", "test", "production"]).default("development"),
  appOrigin: z.string().url().default("http://localhost:5173"),
  apiOrigin: z.string().url().default("http://localhost:3000"),
  /** Folder of the built site, served by the API itself when it is given. */
  webRoot: z.string().optional(),
  logLevel: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  trustProxy: z.boolean().default(false),
  sessionSecret: z.string().min(16).default("development-session-secret-change-me"),
  tokenPepper: z.string().min(16).default("development-token-pepper-change-me"),
  developmentMode: z.boolean().default(false),
  developmentSuperadminUsername: z.string().trim().min(3).max(64).default("dev-superadmin"),
  developmentSuperadminPassword: z.string().min(16).max(256).default("S3aled-Local-Development-Access-2026!"),
  developmentUserUsername: z.string().trim().min(3).max(64).default("dev-user"),
  developmentUserPassword: z.string().min(16).max(256).default("S3aled-Local-Development-Access-2026!"),
  s3Endpoint: z.string().url().optional(),
  s3Region: z.string().default("auto"),
  s3Bucket: z.string().min(1).optional(),
  s3AccessKeyId: z.string().min(1).optional(),
  s3SecretAccessKey: z.string().min(1).optional(),
  s3ForcePathStyle: z.boolean().default(true),
  databaseDriver: z.enum(["sqlite", "postgresql"]).default("sqlite"),
  sqlitePath: z.string().default("./data/application.sqlite"),
  databaseUrl: z.string().optional(),
  /** Root folder of the "local" storage connectors (one sub-folder per connector). Never set from the admin UI. */
  localStorageRoot: z.string().default("./data/local-storage"),
  /** Other folders an administrator may pick for a server disk: "nas=/mnt/nas;ssd=/mnt/ssd". */
  localStorageLocations: z.array(z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/), path: z.string().min(1) })).default([]),
  /** Application settings written in the environment, as they are; the API reads them. */
  settingsVariables: z.record(z.string()).default({}),
  /** Names only, to tell what the environment decides from what is a default. */
  definedVariables: z.array(z.string()).default([]),
  /** Where the encrypted database backups are written. */
  backupDirectory: z.string().default("./data/backups"),
  uploadSingleThresholdBytes: z.number().int().positive().default(104_857_600),
  uploadDefaultPartSizeBytes: z.number().int().positive().default(16_777_216),
  uploadMaxFileSizeBytes: z.number().int().positive().default(536_870_912_000),
  presignedUrlTtlSeconds: z.number().int().min(60).max(3600).default(1800),
});

export type ServerConfig = z.infer<typeof serverConfigSchema>;

/** Settings an administrator could also change in the application. */
const SETTING_NAME = /^(S3ALED__\w+|SMTP_\w+|ALERT_EMAILS|APP_NAME|DEFAULT_THEME|CURRENCY|MAINTENANCE_MODE|MAINTENANCE_MESSAGE|AUDIT_RETENTION_DAYS|SESSION_TTL_HOURS|PWA_ENABLED)$/u;

function storageLocations(value: string | undefined) {
  return (value ?? "").split(";").map((item) => item.trim()).filter(Boolean).map((item) => {
    const separator = item.indexOf("=");
    return { id: item.slice(0, separator).trim().toLowerCase(), path: item.slice(separator + 1).trim() };
  });
}

export function loadServerConfig(source: NodeJS.ProcessEnv): ServerConfig {
  // Compose passes the variables left empty in .env: they mean « not given ».
  const env = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const address = env.PUBLIC_URL?.replace(/\/+$/u, "");
  const inData = (name: string) => (env.DATA_DIR ? `${env.DATA_DIR.replace(/\/+$/u, "")}/${name}` : undefined);
  const config = serverConfigSchema.parse({
    nodeEnv: env.NODE_ENV,
    appOrigin: env.APP_ORIGIN ?? address,
    apiOrigin: env.API_ORIGIN ?? address,
    webRoot: env.WEB_ROOT,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY === "true",
    sessionSecret: env.SESSION_SECRET,
    tokenPepper: env.TOKEN_PEPPER,
    developmentMode: env.DEV_MODE === "true",
    developmentSuperadminUsername: env.DEV_SUPERADMIN_USERNAME,
    developmentSuperadminPassword: env.DEV_SUPERADMIN_PASSWORD,
    developmentUserUsername: env.DEV_USER_USERNAME,
    developmentUserPassword: env.DEV_USER_PASSWORD,
    s3Endpoint: env.S3_ENDPOINT,
    s3Region: env.S3_REGION,
    s3Bucket: env.S3_BUCKET,
    s3AccessKeyId: env.S3_ACCESS_KEY_ID,
    s3SecretAccessKey: env.S3_SECRET_ACCESS_KEY,
    s3ForcePathStyle: env.S3_FORCE_PATH_STYLE !== "false",
    databaseDriver: env.DATABASE_DRIVER,
    sqlitePath: env.SQLITE_PATH ?? inData("application.sqlite"),
    databaseUrl: env.DATABASE_URL,
    localStorageRoot: env.LOCAL_STORAGE_ROOT ?? inData("files"),
    localStorageLocations: storageLocations(env.LOCAL_STORAGE_LOCATIONS),
    settingsVariables: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => SETTING_NAME.test(entry[0]) && entry[1] !== undefined)),
    definedVariables: Object.keys(env).filter((name) => env[name]),
    backupDirectory: env.BACKUP_DIR ?? inData("backups"),
    uploadSingleThresholdBytes: Number(env.UPLOAD_SINGLE_THRESHOLD_BYTES ?? 104_857_600),
    uploadDefaultPartSizeBytes: Number(env.UPLOAD_DEFAULT_PART_SIZE_BYTES ?? 16_777_216),
    uploadMaxFileSizeBytes: Number(env.UPLOAD_MAX_FILE_SIZE_BYTES ?? 536_870_912_000),
    presignedUrlTtlSeconds: Number(env.PRESIGNED_URL_TTL_SECONDS ?? 1800),
  });
  if (config.nodeEnv === "production") {
    if (config.developmentMode) {
      throw new Error("DEV_MODE cannot be enabled in production");
    }
    if (config.sessionSecret === "development-session-secret-change-me" || config.tokenPepper === "development-token-pepper-change-me") {
      throw new Error("SESSION_SECRET and TOKEN_PEPPER must be replaced in production");
    }
    if (config.sessionSecret.length < 32 || config.tokenPepper.length < 32) {
      throw new Error("SESSION_SECRET and TOKEN_PEPPER must contain at least 32 characters in production");
    }
  }
  return config;
}
