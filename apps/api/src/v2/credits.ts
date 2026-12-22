import { later } from "./language.js";
import { getAlertSettings, raiseAlert, resolveAlert } from "./admin-alerts.js";
import { sendNotice } from "./legal.js";
import {
  makeV2Id,
  V2DomainError,
  type EffectiveContextV2,
  type LimitIncreaseRequestV2,
  type UserV2,
} from "@s3aled/domain";
import {
  adjustCredits,
  getEffectiveContext,
  getSettings,
  getUser,
  patchUser,
  RECORD,
  type V2Context,
} from "./core.js";

export async function createLimitIncreaseRequest(
  context: V2Context,
  user: UserV2,
  input: {
    kind: LimitIncreaseRequestV2["kind"];
    requestedValue: number;
    reason: string;
  },
): Promise<LimitIncreaseRequestV2> {
  const ctx = await getEffectiveContext(context, user);
  if (
    !ctx.creditAutomation.allowLimitRequests ||
    !ctx.canRequestLimitIncrease
  ) {
    throw new V2DomainError(
      "LIMIT_REQUESTS_DISABLED",
      "Limit increase requests are disabled",
      403,
    );
  }
  const currentValue = currentLimitValue(user, ctx, input.kind);
  if (input.requestedValue <= currentValue) {
    throw new V2DomainError(
      "LIMIT_REQUEST_NOT_HIGHER",
      "Requested value must exceed the current value",
      400,
    );
  }
  const now = context.now().toISOString();
  const request: LimitIncreaseRequestV2 = {
    id: makeV2Id("lim"),
    userId: user.id,
    kind: input.kind,
    currentValue,
    requestedValue: input.requestedValue,
    reason: input.reason,
    status: "PENDING",
    createdAt: now,
    updatedAt: now,
  };
  await context.repository.transaction(async () => {
    await context.repository.lockRecord(RECORD.user, user.id);
    const pending =
      await context.repository.listRecords<LimitIncreaseRequestV2>(
        RECORD.limitRequest,
        {
          ownerId: user.id,
          status: "PENDING",
        },
      );
    if (pending.some((record) => record.data.kind === input.kind)) {
      throw new V2DomainError(
        "LIMIT_REQUEST_PENDING",
        "A request of this type is already pending",
        409,
      );
    }
    await putLimitRequest(context, request);
  });
  await raiseAlert(context, "LIMIT_REQUEST", request.id, later("{displayName} demande une limite plus haute", { displayName: user.displayName }), request.reason || later("Sans explication."));
  return request;
}

export async function cancelLimitIncreaseRequest(
  context: V2Context,
  userId: string,
  id: string,
): Promise<void> {
  const request = await getOwnedRequest(context, userId, id);
  if (request.status !== "PENDING")
    throw new V2DomainError(
      "LIMIT_REQUEST_FINAL",
      "Request is already finalized",
      409,
    );
  await putLimitRequest(context, {
    ...request,
    status: "CANCELLED",
    updatedAt: context.now().toISOString(),
  });
  await resolveAlert(context, "LIMIT_REQUEST", id);
}

export async function reviewLimitIncreaseRequest(
  context: V2Context,
  reviewerId: string,
  id: string,
  input: {
    decision: "APPROVED" | "REJECTED";
    note?: string | undefined;
    grantedValue?: number | undefined;
  },
): Promise<LimitIncreaseRequestV2> {
  const record = await context.repository.getRecord<LimitIncreaseRequestV2>(
    RECORD.limitRequest,
    id,
  );
  if (!record)
    throw new V2DomainError(
      "LIMIT_REQUEST_NOT_FOUND",
      "Limit request not found",
      404,
    );
  const request = record.data;
  if (request.status !== "PENDING")
    throw new V2DomainError(
      "LIMIT_REQUEST_FINAL",
      "Request is already finalized",
      409,
    );
  const grantedValue = input.grantedValue ?? request.requestedValue;
  if (input.decision === "APPROVED") {
    if (grantedValue <= request.currentValue)
      throw new V2DomainError(
        "GRANTED_LIMIT_INVALID",
        "Granted value must exceed current value",
        400,
      );
    const user = await getUser(context, request.userId);
    if (request.kind === "CREDIT_BALANCE") {
      await adjustCredits(
        context,
        reviewerId,
        user.id,
        grantedValue - user.creditBalanceMicros,
        `Approved limit request ${request.id}`,
        `limit-request:${request.id}`,
      );
    } else {
      const field = limitOverrideField(request.kind);
      await patchUser(context, reviewerId, user.id, {
        limits: { [field]: grantedValue },
      });
    }
  }
  const reviewedAt = context.now().toISOString();
  const reviewed: LimitIncreaseRequestV2 = {
    ...request,
    status: input.decision,
    reviewedAt,
    reviewedBy: reviewerId,
    ...(input.note ? { reviewNote: input.note } : {}),
    ...(input.decision === "APPROVED" ? { grantedValue } : {}),
    updatedAt: reviewedAt,
  };
  await putLimitRequest(context, reviewed);
  await resolveAlert(context, "LIMIT_REQUEST", id);
  const requester = await getUser(context, request.userId);
  if (requester.email && requester.status === "ACTIVE" && (await getAlertSettings(context)).tellRequester)
    await sendNotice(context, [requester.email], input.decision === "APPROVED" ? later("Votre demande de limite est acceptée") : later("Votre demande de limite est refusée"),
      input.decision === "APPROVED" ? later("Votre nouvelle limite s’applique dès maintenant.") : (input.note ? later("{message}\n\n{note}", { message: later("Vos limites ne changent pas."), note: input.note }) : later("Vos limites ne changent pas.")), requester.displayName);
  return reviewed;
}

function currentLimitValue(
  user: UserV2,
  limits: EffectiveContextV2,
  kind: LimitIncreaseRequestV2["kind"],
): number {
  if (kind === "STORAGE_QUOTA") return limits.storageQuotaBytes;
  if (kind === "MONTHLY_CREDITS") return limits.monthlyCreditLimitMicros ?? 0;
  if (kind === "CREDIT_BALANCE") return user.creditBalanceMicros;
  if (kind === "FILE_SIZE") return limits.maxFileSizeBytes;
  return limits.maxTransferBytes;
}

function limitOverrideField(
  kind: Exclude<LimitIncreaseRequestV2["kind"], "CREDIT_BALANCE">,
) {
  if (kind === "STORAGE_QUOTA") return "storageQuotaBytes" as const;
  if (kind === "MONTHLY_CREDITS") return "monthlyCreditLimitMicros" as const;
  if (kind === "FILE_SIZE") return "maxFileSizeBytes" as const;
  return "maxTransferBytes" as const;
}

async function getOwnedRequest(
  context: V2Context,
  userId: string,
  id: string,
): Promise<LimitIncreaseRequestV2> {
  const record = await context.repository.getRecord<LimitIncreaseRequestV2>(
    RECORD.limitRequest,
    id,
  );
  if (!record || record.data.userId !== userId)
    throw new V2DomainError(
      "LIMIT_REQUEST_NOT_FOUND",
      "Limit request not found",
      404,
    );
  return record.data;
}

async function putLimitRequest(
  context: V2Context,
  request: LimitIncreaseRequestV2,
): Promise<void> {
  await context.repository.putRecord(RECORD.limitRequest, request.id, request, {
    ownerId: request.userId,
    status: request.status,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  });
}
