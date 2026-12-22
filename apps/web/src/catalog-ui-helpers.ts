import { isLimitParam, type SettingParameter } from "@s3aled/contracts";

/** "interfacePolicy.showCreditBalance" → "interfacePolicy"; a limit has none. */
export function profileParamPolicyNamespace(param: SettingParameter): string | null {
  if (isLimitParam(param)) return null;
  const namespace = param.path.split(".")[0] ?? null;
  return namespace === "defaultFinancialProfile" ? "financialProfile" : namespace;
}

/** "limits.storageQuotaBytes" → "storageQuotaBytes" */
export function profileParamFieldKey(param: SettingParameter): string {
  return param.path.split(".").at(-1) ?? param.path;
}
