import { describe, expect, it } from "vitest";
import type { LimitsV2 } from "@s3aled/contracts";
import {
  V2DomainError,
  chooseV2MultipartPartSize,
  effectiveLimits,
  sanitizeV2ObjectName,
  validatePolicyChoice,
  type AccountTypeV2,
} from "./v2.js";

const baseLimits: LimitsV2 = {
  storageQuotaBytes: 1_000,
  maxFileSizeBytes: 500,
  maxTransferBytes: 800,
  maxFilesPerTransfer: 10,
  maxActiveUploads: 2,
  maxActiveTransfers: 3,
  maxActiveFileRequests: 1,
  maxActiveGuestPasses: 1,
  maxShareExpiryDays: 30,
  maxDownloadsPerTransfer: null,
  monthlyCreditLimitMicros: null,
  maxCreditHoldMicros: null,
  canCreateFileRequests: true,
  canCreateGuestPasses: true,
  canUseEncryption: true,
  canDisableIntegrity: true,
  canRequestLimitIncrease: true,
  canUseUnlimitedDownloads: true,
  canRotateShareTokens: true,
  canChangePassword: true,
};

const accountType: AccountTypeV2 = {
  id: "STANDARD",
  label: "Standard",
  description: "Standard account",
  role: "USER",
  enabled: true,
  limits: { maxActiveUploads: 5, maxDownloadsPerTransfer: null },
  policies: {
    featureFlags: {},
    uploadPolicy: {},
    sharingPolicy: {},
    interfacePolicy: {},
    userCustomization: {},
    creditAutomation: {},
  },
  automationRules: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
describe("V2 domain rules", () => {
  it("resolves overrides without exceeding global ceilings", () => {
    const ceilings: LimitsV2 = {
      ...baseLimits,
      maxActiveUploads: 4,
      maxDownloadsPerTransfer: 100,
      canUseEncryption: false,
    };
    const result = effectiveLimits(
      baseLimits,
      accountType,
      { maxActiveUploads: 8 },
      ceilings,
    );
    expect(result.maxActiveUploads).toBe(4);
    expect(result.maxDownloadsPerTransfer).toBe(100);
    expect(result.canUseEncryption).toBe(false);
  });

  it("chooses S3-compatible multipart sizes", () => {
    const mib = 1024 ** 2;
    expect(chooseV2MultipartPartSize(1, mib)).toBe(5 * mib);
    const huge = chooseV2MultipartPartSize(80 * 1024 ** 3, 5 * mib);
    expect(Math.ceil((80 * 1024 ** 3) / huge)).toBeLessThanOrEqual(10_000);
    expect(huge % mib).toBe(0);
  });
  it("sanitizes object names without producing an empty key", () => {
    expect(sanitizeV2ObjectName(" folder\\unsafe/ name.txt ")).toBe(
      "folder_unsafe_ name.txt",
    );
    expect(sanitizeV2ObjectName("\n\t")).toBe("__");
    expect(sanitizeV2ObjectName("x".repeat(400))).toHaveLength(240);
  });

  it("enforces required and forbidden policy choices", () => {
    expect(() =>
      validatePolicyChoice("REQUIRED", false, "REQUIRED", "Encryption"),
    ).toThrowError(V2DomainError);
    expect(() =>
      validatePolicyChoice("FORBIDDEN", true, "FORBIDDEN", "Encryption"),
    ).toThrowError(V2DomainError);
    expect(() =>
      validatePolicyChoice("ALLOWED", true, "ALLOWED", "Encryption"),
    ).not.toThrow();
  });
});
