import type { SettingParameter } from "@s3aled/contracts";
import type { AdminSettings } from "./control-api";

/**
 * Conditional visibility rules for profile parameters.
 * Documented exceptions where a field is only relevant when another setting has a specific value.
 */
export function isProfileParamVisible(
  param: SettingParameter,
  effectivePolicy: Record<string, unknown>,
  globalSettings?: AdminSettings | null,
): boolean {
  const path = param.path;

  // File filter fields conditional visibility
  if (path === "uploadPolicy.allowedExtensions" || path === "uploadPolicy.allowedMimeTypes") {
    const uploadPolicy = (effectivePolicy.uploadPolicy as Record<string, unknown> | undefined) ?? globalSettings?.uploadPolicy;
    const mode = uploadPolicy?.fileFilterMode;
    return mode === "ALLOW";
  }

  if (path === "uploadPolicy.blockedExtensions" || path === "uploadPolicy.blockedMimeTypes") {
    const uploadPolicy = (effectivePolicy.uploadPolicy as Record<string, unknown> | undefined) ?? globalSettings?.uploadPolicy;
    const mode = uploadPolicy?.fileFilterMode;
    return mode === "BLOCK";
  }

  // Required integrity mode visibility
  if (path === "uploadPolicy.requiredIntegrityMode") {
    const uploadPolicy = (effectivePolicy.uploadPolicy as Record<string, unknown> | undefined) ?? globalSettings?.uploadPolicy;
    return uploadPolicy?.integrityPolicy === "REQUIRED";
  }

  return true;
}
