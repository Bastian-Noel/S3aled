import type { ProfileAutomationEventV2 } from "@s3aled/domain";
import { makeV2Id } from "@s3aled/domain";
import { RECORD, type V2Context } from "./core.js";

export interface AutomationEventRecord {
  id: string;
  userId: string;
  event: ProfileAutomationEventV2;
  payload: Record<string, string | number | boolean>;
  createdAt: string;
  /** Rules that have dealt with this event: a retry never runs them again. */
  doneRuleIds?: string[];
}

/** Queues a business event: the rules listening to it run at the next maintenance. */
export async function emitProfileAutomationEvent(
  context: V2Context,
  input: Pick<AutomationEventRecord, "userId" | "event"> & { payload?: AutomationEventRecord["payload"] },
): Promise<void> {
  await saveAutomationEvent(context, {
    id: makeV2Id("pae"),
    userId: input.userId,
    event: input.event,
    payload: input.payload ?? {},
    createdAt: context.now().toISOString(),
  });
}

export async function saveAutomationEvent(context: V2Context, record: AutomationEventRecord): Promise<void> {
  await context.repository.putRecord(RECORD.profileAutomationEvent, record.id, record, {
    ownerId: record.userId,
    status: "PENDING",
    createdAt: record.createdAt,
    updatedAt: record.createdAt,
  });
}
