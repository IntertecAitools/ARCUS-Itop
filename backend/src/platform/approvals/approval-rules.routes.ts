import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { idParam, parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { MAX_HOURS } from "./approval-rules.service.js";
import { DECISIONS, type ApprovalRuleInput } from "./approval-rules.types.js";

const id = z.number().int().positive();
const ids = z.array(id).max(100);
/** A kept part's ref, as the rule's DTO gave it: "<level>:<index>". */
const ref = z.string().regex(/^[12]:\d{1,2}$/);

const approver = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("people"), ids }),
  z.object({ kind: z.literal("manager") }),
  z.object({ kind: z.literal("team_members"), teamIds: ids }),
  z.object({ kind: z.literal("team_leads"), teamIds: ids }),
  z.object({ kind: z.literal("kept"), ref }),
]);

const standIn = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("people"), ids }),
  z.object({ kind: z.literal("approver_manager") }),
  z.object({ kind: z.literal("kept"), ref }),
]);

const level = z.object({
  approvers: z.array(approver).max(10),
  decision: z.enum(DECISIONS as [string, ...string[]]),
  timeLimitHours: z.number().int().min(0).max(MAX_HOURS),
  onTimeout: z.enum(["approve", "reject"]),
  standIn: z
    .object({ who: z.array(standIn).max(10), afterPercent: z.number().int().min(0).max(100) })
    .nullable()
    .optional(),
});

const ruleSchema = z.object({
  name: z.string().max(255),
  description: z.string().max(5_000).optional(),
  workingHoursId: id,
  requestTypeIds: z.array(id).max(1_000),
  levels: z.array(level).min(1).max(2),
});

const idParams = z.object({ id: idParam });

/**
 * Approval rules: who must approve requests of which request types. Under
 * /api/admin/approvals, so the guard keeps them to administrators and the
 * licence to editions with approvals (`approvals_forms`).
 */
export function registerApprovalRuleRoutes(app: FastifyInstance, services: Services): void {
  const { approvalRules } = services;
  const base = "/api/admin/approvals/rules";

  app.get(base, async () => ({ rules: await approvalRules.list() }));

  /** What the editor offers: request types, working hours, teams; and whether mail is set up. */
  app.get("/api/admin/approvals/rule-options", async () => approvalRules.options());

  app.get(`${base}/:id`, async (request) => {
    const { id: ruleId } = parse(idParams, request.params, "path parameters");
    return approvalRules.get(ruleId);
  });

  app.post(base, async (request, reply) => {
    const body = parse(ruleSchema, request.body, "request body") as ApprovalRuleInput;
    const rule = await approvalRules.create(body);
    reply.code(201);
    return rule;
  });

  app.put(`${base}/:id`, async (request) => {
    const { id: ruleId } = parse(idParams, request.params, "path parameters");
    const body = parse(ruleSchema, request.body, "request body") as ApprovalRuleInput;
    return approvalRules.update(ruleId, body);
  });

  app.delete(`${base}/:id`, async (request, reply) => {
    const { id: ruleId } = parse(idParams, request.params, "path parameters");
    await approvalRules.remove(ruleId);
    reply.code(204);
    return null;
  });
}
