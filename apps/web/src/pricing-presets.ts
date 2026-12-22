import { t } from "./i18n";
import type { StorageSummary } from "./control-api";

/**
 * Public list prices of the storage providers, used to pre-fill the pricing page.
 * Versioned data with a date, never constants spread in the code (see GESTION-FINANCIERE-V2-MIGRATION §6).
 * Amounts are in US dollars and may be outdated: the page says so and the admin stays in charge.
 */
export interface PricingPreset {
  provider: NonNullable<StorageSummary["provider"]>;
  label: string;
  /** When the figures were read from the public price page. */
  recordedAt: string;
  sourceUrl: string;
  currency: "USD";
  /** Values written into the credit catalog, in micro-units per unit. */
  values: {
    uploadGiBMicros: number;
    storageGiBMonthMicros: number;
    downloadGiBMicros: number;
    classAOperationsPerMillionMicros: number;
    classBOperationsPerMillionMicros: number;
  };
  notes: string[];
}

const usd = (value: number) => Math.round(value * 1_000_000);

export const PRICING_PRESETS: PricingPreset[] = [
  {
    provider: "CLOUDFLARE_R2",
    label: t("Cloudflare R2 · Standard"),
    recordedAt: t("décembre 2026"),
    sourceUrl: "https://developers.cloudflare.com/r2/pricing/",
    currency: "USD",
    values: { uploadGiBMicros: 0, storageGiBMonthMicros: usd(0.015), downloadGiBMicros: 0, classAOperationsPerMillionMicros: usd(4.5), classBOperationsPerMillionMicros: usd(0.36) },
    notes: [t("Sortie Internet gratuite."), t("Hausse annoncée du stockage à 0,0185 $/Go-mois : nouveaux comptes dès le 1er janvier 2027, comptes existants dès le 15 mars 2027."), t("Offre gratuite mensuelle (10 Go, 1 M écritures, 10 M lectures) non déduite ici.")],
  },
  {
    provider: "AWS_S3",
    label: t("Amazon S3 · Standard, us-east-1"),
    recordedAt: t("2025 (lecture seule confirmée en décembre 2026)"),
    sourceUrl: "https://aws.amazon.com/s3/pricing/",
    currency: "USD",
    values: { uploadGiBMicros: 0, storageGiBMonthMicros: usd(0.023), downloadGiBMicros: usd(0.09), classAOperationsPerMillionMicros: usd(5), classBOperationsPerMillionMicros: usd(0.4) },
    notes: [t("Seul le prix des lectures a pu être revérifié ; stockage, écritures et sortie viennent d’un relevé antérieur."), t("100 Go de sortie gratuits par mois ; les prix varient selon la région.")],
  },
  {
    provider: "BACKBLAZE_B2",
    label: "Backblaze B2",
    recordedAt: t("décembre 2026"),
    sourceUrl: "https://www.backblaze.com/cloud-storage/pricing",
    currency: "USD",
    values: { uploadGiBMicros: 0, storageGiBMonthMicros: usd(0.00695), downloadGiBMicros: usd(0.01), classAOperationsPerMillionMicros: 0, classBOperationsPerMillionMicros: 0 },
    notes: [t("Sortie gratuite jusqu’à 3 fois le volume stocké, puis tarif indiqué."), t("Écritures et lectures gratuites ; 10 premiers Go de stockage offerts.")],
  },
  {
    provider: "WASABI",
    label: t("Wasabi · paiement à l’usage"),
    recordedAt: t("décembre 2026"),
    sourceUrl: "https://wasabi.com/pricing",
    currency: "USD",
    values: { uploadGiBMicros: 0, storageGiBMonthMicros: usd(0.00799), downloadGiBMicros: 0, classAOperationsPerMillionMicros: 0, classBOperationsPerMillionMicros: 0 },
    notes: [t("Durée minimale de stockage de 90 jours et facturation minimale de 1 To actif."), t("Sortie et requêtes sans frais dans la limite d’un usage raisonnable.")],
  },
];

/** A "custom" S3 endpoint often is a known provider: recognise it from the host. */
export function inferStorageProvider(storage: Pick<StorageSummary, "provider" | "endpoint"> | null | undefined): StorageSummary["provider"] {
  if (!storage) return null;
  if (storage.provider && storage.provider !== "CUSTOM") return storage.provider;
  const host = (() => { try { return new URL(storage.endpoint ?? "").hostname; } catch { return ""; } })();
  if (host.endsWith(".r2.cloudflarestorage.com")) return "CLOUDFLARE_R2";
  if (host.endsWith(".amazonaws.com")) return "AWS_S3";
  if (host.endsWith(".backblazeb2.com")) return "BACKBLAZE_B2";
  if (host.endsWith(".wasabisys.com")) return "WASABI";
  return storage.provider;
}

export function pricingPresetFor(provider: StorageSummary["provider"] | undefined) {
  return PRICING_PRESETS.find((preset) => preset.provider === provider) ?? null;
}
