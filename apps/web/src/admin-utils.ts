import { t } from "./i18n";
import type { AdminPermissionV2 } from "@s3aled/contracts";

export function getPath(source: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (current, segment) =>
      current && typeof current === "object"
        ? (current as Record<string, unknown>)[segment]
        : undefined,
    source,
  );
}

export function setPath(source: unknown, path: string, value: unknown): unknown {
  if (!source || typeof source !== "object") return source;
  const segments = path.split(".");
  let cursor = source as Record<string, unknown>;
  for (const segment of segments.slice(0, -1)) {
    const next = cursor[segment];
    if (!next || typeof next !== "object") cursor[segment] = {};
    cursor = cursor[segment] as Record<string, unknown>;
  }
  cursor[segments.at(-1)!] = value;
  return source;
}

export function parseList(value: string, previous: unknown) {
  const parts = value.split(",").map((item) => item.trim()).filter(Boolean);
  return Array.isArray(previous) && previous.every((item) => typeof item === "number")
    ? parts.map(Number).filter(Number.isFinite)
    : parts;
}

export function parseTiers(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean).map((item) => {
    const [downloads = Number.NaN, percent = Number.NaN] = item.split(":").map(Number);
    return { minDownloads: downloads, discountBps: Math.round(percent * 100) };
  }).filter((item) => Number.isFinite(item.minDownloads) && Number.isFinite(item.discountBps));
}

export function stripReadOnlySmtp(value: unknown) {
  if (!value || typeof value !== "object") return value;
  const copy = { ...(value as Record<string, unknown>) };
  for (const key of ["passwordConfigured", "oauthConfigured", "customCaConfigured", "clientCertificateConfigured"]) delete copy[key];
  for (const key of ["password", "accessToken", "refreshToken", "clientId", "clientSecret", "customCa", "clientCertificate", "clientPrivateKey"])
    if (!copy[key]) delete copy[key];
  return copy;
}

export function round(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
}

const PERMISSION_DESCRIPTIONS: Record<AdminPermissionV2, string> = {
  DASHBOARD_VIEW: t("Consulter les statistiques globales."),
  AUDIT_VIEW: t("Lire le journal d’audit filtré."),
  NOTIFICATIONS_VIEW: t("Consulter la file de notifications."),
  NOTIFICATIONS_PROCESS: t("Déclencher le traitement de la file."),
  MAINTENANCE_RUN: t("Exécuter les tâches de nettoyage."),
};
const PERMISSION_LABELS: Record<AdminPermissionV2, string> = {
  DASHBOARD_VIEW: t("Voir le tableau de bord"),
  AUDIT_VIEW: t("Consulter le journal d’audit"),
  NOTIFICATIONS_VIEW: t("Consulter les notifications"),
  NOTIFICATIONS_PROCESS: t("Traiter les notifications"),
  MAINTENANCE_RUN: t("Lancer la maintenance"),
};

export const adminPermissionDescription = (permission: AdminPermissionV2) => PERMISSION_DESCRIPTIONS[permission];
export const adminPermissionLabel = (permission: AdminPermissionV2) => PERMISSION_LABELS[permission];
