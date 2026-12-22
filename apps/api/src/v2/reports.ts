/** Reported links: anyone may report one, only the administration blocks it. A blocked link stops at once and its owner cannot reopen it. */
import { later } from "./language.js";
import { z } from "zod";
import { decryptServerSecret, encryptServerSecret, hashOpaqueToken } from "@s3aled/auth";
import { makeV2Id, V2DomainError, type FileRequestV2, type GuestPassV2, type StoredFileV2, type TransferV2, type UserV2 } from "@s3aled/domain";
import { RECORD, writeAudit, type V2Context } from "./core.js";
import { raiseAlert, resolveAlert } from "./admin-alerts.js";
import { getLegal, sendNotice } from "./legal.js";
import { revokeTransfer } from "./sharing.js";

const KINDS = { transfer: RECORD.transfer, file_request: RECORD.fileRequest, guest_pass: RECORD.guestPass } as const;
type Kind = keyof typeof KINDS;
type Link = TransferV2 | FileRequestV2 | GuestPassV2;
export const REPORT_REASONS = ["MALWARE", "PHISHING", "ILLEGAL", "ABUSE", "COPYRIGHT", "PRIVACY", "OTHER"] as const;
export const reportSchema = z.object({
  kind: z.enum(["transfer", "file_request", "guest_pass"]),
  /** The public part of the link. The key after « # » never leaves the visitor's browser. */
  token: z.string().trim().min(1).max(200),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(4_000),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  /** The visitor lets the administration open the link. */
  shareLink: z.boolean(),
});
export const reportDecisionSchema = z.object({ decision: z.enum(["BLOCK", "UNBLOCK", "DISMISS", "DELETE_FILES"]), note: z.string().trim().max(1_000).optional() });

export interface ReportV2 {
  id: string;
  target: { kind: Kind; id: string; ownerId: string };
  reason: (typeof REPORT_REASONS)[number];
  details: string;
  email?: string;
  /** Encrypted, and forgotten once the report is handled. */
  sealedToken?: string;
  status: "OPEN" | "BLOCKED" | "DISMISSED" | "REMOVED";
  createdAt: string;
  handledAt?: string;
  handledBy?: string;
  note?: string;
}

const putReport = (context: V2Context, report: ReportV2) =>
  context.repository.putRecord(RECORD.report, report.id, report, { status: report.status, createdAt: report.createdAt, updatedAt: report.handledAt ?? report.createdAt });

export async function createReport(context: V2Context, input: z.infer<typeof reportSchema>): Promise<void> {
  if (!(await getLegal(context)).reportsEnabled) throw new V2DomainError("REPORTS_CLOSED", "Reports are closed", 403);
  const link = (await context.repository.findByTokenHash<Link>(KINDS[input.kind], hashOpaqueToken(input.token, context.config.tokenPepper)))?.data;
  if (!link) throw new V2DomainError("REPORT_LINK_UNKNOWN", "This link is not known here", 404);
  const now = context.now().toISOString();
  const report: ReportV2 = {
    id: makeV2Id("rep"), target: { kind: input.kind, id: link.id, ownerId: link.ownerId }, reason: input.reason, details: input.details, status: "OPEN", createdAt: now,
    ...(input.email ? { email: input.email } : {}),
    ...(input.shareLink ? { sealedToken: encryptServerSecret(input.token, context.config.sessionSecret) } : {}),
  };
  const known = (await context.repository.listRecords<ReportV2>(RECORD.report, { status: "OPEN" })).some(({ data }) => data.target.id === link.id);
  await putReport(context, report);
  await writeAudit(context, "SYSTEM", "report.create", input.kind, link.id, { reason: input.reason });
  // One message for a link, however many people report it.
  if (!known) await raiseAlert(context, "REPORT", link.id, later("Un lien vient d’être signalé"), later("Un visiteur a signalé un lien du service."));
}

const pathOf = (kind: Kind, token: string) => `/${kind === "transfer" ? "" : kind === "file_request" ? "demande/" : "invite/"}${encodeURIComponent(token)}`;

export async function listReports(context: V2Context) {
  const { repository } = context;
  const reports = (await repository.listRecords<ReportV2>(RECORD.report, { limit: 500 })).map((record) => record.data);
  return Promise.all(reports.map(async ({ sealedToken, ...report }) => {
    const [link, owner] = await Promise.all([
      repository.getRecord<Link>(KINDS[report.target.kind], report.target.id),
      repository.getRecord<UserV2>(RECORD.user, report.target.ownerId),
    ]);
    const data = link?.data;
    const fileIds = data && "fileIds" in data ? data.fileIds : [];
    const files = (await Promise.all(fileIds.map((id) => repository.getRecord<StoredFileV2>(RECORD.file, id)))).flatMap((file) => (file && file.data.status === "AVAILABLE" ? [file.data] : []));
    return {
      ...report,
      owner: owner ? { id: owner.data.id, displayName: owner.data.displayName, username: owner.data.username, status: owner.data.status } : null,
      link: data ? {
        status: data.status, createdAt: data.createdAt, expiresAt: data.expiresAt, blocked: Boolean(data.blockedAt), byGuest: "createdByGuest" in data && data.createdByGuest,
        encrypted: files.some((file) => file.encrypted), files: files.length, bytes: files.reduce((sum, file) => sum + file.sourceSizeBytes, 0),
      } : null,
      ...(sealedToken && report.status === "OPEN" ? { path: pathOf(report.target.kind, openSealed(context, sealedToken)) } : {}),
    };
  }));
}
function openSealed(context: V2Context, value: string): string {
  try { return decryptServerSecret(value, context.config.sessionSecret); } catch { return ""; }
}


/** One decision settles every open report of the same link. */
export async function decideReport(context: V2Context, actorId: string, id: string, input: z.infer<typeof reportDecisionSchema>): Promise<void> {
  const { repository } = context;
  const report = (await repository.getRecord<ReportV2>(RECORD.report, id))?.data;
  if (!report) throw new V2DomainError("REPORT_NOT_FOUND", "Report not found", 404);
  const { target } = report;
  const now = context.now().toISOString();
  if (input.decision === "DELETE_FILES" && target.kind !== "transfer") throw new V2DomainError("REPORT_DECISION_INVALID", "Only a share has files to delete", 409);
  if (input.decision !== "DISMISS") await repository.transaction(async () => {
    await repository.lockRecord(KINDS[target.kind], target.id);
    const record = await repository.getRecord<Link>(KINDS[target.kind], target.id);
    if (!record) throw new V2DomainError("REPORT_LINK_GONE", "This link no longer exists", 410);
    const { blockedAt: _blocked, ...link } = record.data;
    await repository.putRecord(record.type, record.id, { ...link, ...(input.decision === "UNBLOCK" ? {} : { blockedAt: now }), updatedAt: now }, { ...record.index, updatedAt: now });
  });
  // Blocked first: the link is already closed if the storage fails to delete.
  if (input.decision === "DELETE_FILES") await revokeTransfer(context, target.ownerId, target.id);
  const status = ({ BLOCK: "BLOCKED", DELETE_FILES: "REMOVED", DISMISS: "DISMISSED", UNBLOCK: "DISMISSED" } as const)[input.decision];
  for (const { data } of await repository.listRecords<ReportV2>(RECORD.report)) {
    if (data.target.id !== target.id || (data.id !== id && data.status !== "OPEN")) continue;
    const { sealedToken: _token, ...kept } = data;
    await putReport(context, { ...kept, status, handledAt: now, handledBy: actorId, ...(input.note ? { note: input.note } : {}) });
  }
  await writeAudit(context, actorId, `report.${input.decision.toLowerCase()}`, target.kind, target.id, input.note ? { note: input.note } : {});
  await resolveAlert(context, "REPORT", target.id);
  if (input.decision === "DISMISS") return;
  const owner = (await repository.getRecord<UserV2>(RECORD.user, target.ownerId))?.data;
  if (!owner?.email) return;
  const what = {
    transfer: { BLOCK: later("Un de vos partages a été bloqué par l’administration après un signalement."), DELETE_FILES: later("Un de vos partages a été bloqué et ses fichiers supprimés par l’administration après un signalement."), UNBLOCK: later("Un de vos partages fonctionne de nouveau : l’administration a levé le blocage.") },
    file_request: { BLOCK: later("Une de vos demandes de fichiers a été bloquée par l’administration après un signalement."), UNBLOCK: later("Une de vos demandes de fichiers fonctionne de nouveau : l’administration a levé le blocage.") },
    guest_pass: { BLOCK: later("Un de vos liens d’envoi invité a été bloqué par l’administration après un signalement."), UNBLOCK: later("Un de vos liens d’envoi invité fonctionne de nouveau : l’administration a levé le blocage.") },
  }[target.kind];
  const message = input.decision === "UNBLOCK" ? what.UNBLOCK : input.decision === "DELETE_FILES" && "DELETE_FILES" in what ? what.DELETE_FILES : what.BLOCK;
  await sendNotice(context, [owner.email], input.decision === "UNBLOCK" ? later("Votre lien fonctionne de nouveau") : later("Votre lien a été bloqué"), input.note ? later("{message}\n\n{note}", { message, note: input.note }) : message, owner.displayName);
}
