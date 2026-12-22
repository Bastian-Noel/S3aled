/** Routes of what the public is owed: legal pages, reports, and rights over personal data. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthenticatedV2, V2Context } from "./core.js";
import { getLegal, legalSchema, saveLegal } from "./legal.js";
import { documentSchema, legalFacts, publicLegal, recordDocument, type Connectors } from "./legal-facts.js";
import { FixedWindowRateLimiter } from "./policies.js";
import { askAccountDeletion, cancelMyRequest, decidePrivacyRequest, exportMyData, listPrivacyRequests, myRequests, privacyCodeSchema, privacyDecisionSchema, privacyRequestSchema, sendPrivacyCode, sendPrivacyRequest } from "./privacy.js";
import { createReport, decideReport, listReports, reportDecisionSchema, reportSchema } from "./reports.js";

const HOUR = 3_600_000;
const idParams = z.object({ id: z.string().min(1).max(200) });
type Guard = (request: FastifyRequest, mutate?: boolean) => Promise<AuthenticatedV2>;

export function registerCareRoutes(app: FastifyInstance, context: V2Context, requireAuth: Guard, requireSuperAdmin: Guard, connectors: Connectors): void {
  const limiter = new FixedWindowRateLimiter();

  app.get("/v2/public/legal", async () => publicLegal(context, connectors));
  app.post("/v2/public/reports", async (request, reply) => {
    const input = reportSchema.parse(request.body);
    limiter.enforce(`report:${request.ip}`, 10, HOUR);
    await createReport(context, input);
    return reply.code(201).send({ ok: true });
  });
  app.post("/v2/public/privacy/code", async (request, reply) => {
    const { email } = privacyCodeSchema.parse(request.body);
    limiter.enforce(`privacy-ip:${request.ip}`, 10, HOUR);
    limiter.enforce(`privacy:${email}`, 5, HOUR);
    await sendPrivacyCode(context, email);
    return reply.code(202).send({ ok: true });
  });
  app.post("/v2/public/privacy/requests", async (request) => {
    const input = privacyRequestSchema.parse(request.body);
    limiter.enforce(`privacy-try:${request.ip}`, 30, HOUR);
    return sendPrivacyRequest(context, input);
  });

  app.get("/v2/me/data-export", async (request, reply) => {
    const { user } = await requireAuth(request);
    limiter.enforce(`export:${user.id}`, 10, HOUR);
    reply.header("content-disposition", "attachment; filename=\"mes-donnees.json\"");
    return exportMyData(context, user);
  });
  app.get("/v2/me/privacy-requests", async (request) => {
    const { user } = await requireAuth(request);
    return { items: await myRequests(context, user.id), answerDays: (await getLegal(context)).answerDays };
  });
  app.post("/v2/me/privacy-requests", async (request, reply) => {
    const { user } = await requireAuth(request, true);
    const { message } = z.object({ message: z.string().trim().max(4_000).default("") }).parse(request.body ?? {});
    await askAccountDeletion(context, user, message);
    return reply.code(201).send({ items: await myRequests(context, user.id) });
  });
  app.delete("/v2/me/privacy-requests/:id", async (request) => {
    const { user } = await requireAuth(request, true);
    await cancelMyRequest(context, user.id, idParams.parse(request.params).id);
    return { items: await myRequests(context, user.id) };
  });

  app.get("/v2/admin/legal", async (request) => { await requireSuperAdmin(request); return getLegal(context); });
  app.put("/v2/admin/legal", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    return saveLegal(context, user.id, legalSchema.parse(request.body));
  });
  app.get("/v2/admin/legal/facts", async (request) => { await requireSuperAdmin(request); return legalFacts(context, connectors); });
  app.post("/v2/admin/legal/documents", async (request) => {
    await requireSuperAdmin(request, true);
    return recordDocument(context, connectors, documentSchema.parse(request.body));
  });
  app.get("/v2/admin/reports", async (request) => { await requireSuperAdmin(request); return { items: await listReports(context) }; });
  app.post("/v2/admin/reports/:id/decision", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await decideReport(context, user.id, idParams.parse(request.params).id, reportDecisionSchema.parse(request.body));
    return { items: await listReports(context) };
  });
  app.get("/v2/admin/privacy-requests", async (request) => { await requireSuperAdmin(request); return { items: await listPrivacyRequests(context) }; });
  app.post("/v2/admin/privacy-requests/:id/decision", async (request) => {
    const { user } = await requireSuperAdmin(request, true);
    await decidePrivacyRequest(context, user.id, idParams.parse(request.params).id, privacyDecisionSchema.parse(request.body));
    return { items: await listPrivacyRequests(context) };
  });
}
