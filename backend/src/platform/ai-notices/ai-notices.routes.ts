import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { assertPlatformOperator, operatorPolicy } from "../operator.js";
import { AI_FEATURES } from "./ai-notices.service.js";

const BODY_LIMIT = 3 * 1_048_576;
const model = z.string().trim().min(1).max(120);
const changeBody = z
  .object({
    feature: z.enum(AI_FEATURES),
    fromModel: model,
    toModel: model,
    reason: z.string().trim().min(10).max(1_000),
    effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    emergencyReason: z.string().trim().max(500).optional(),
    evaluation: z.object({ file: z.string().trim().min(1).max(200), passed: z.boolean(), notes: z.string().max(2_000).optional(), results: z.unknown() }).strict(),
    notify: z.array(z.string().email().max(255)).max(500).optional(),
  })
  .strict();
const idParam = z.object({ id: z.string().regex(/^AIC-\d{4}-\d{3,}$/) });

/**
 * AI model change notices (AI-13). Every signed-in user of a tenant with
 * the ai_model_notices flag reads the notices (GET /api/ai/model-notices);
 * the platform operator announces and withdraws changes.
 */
export function registerAiNoticeRoutes(app: FastifyInstance, services: Services): void {
  const { aiNotices, featureFlags } = services;
  const policy = operatorPolicy(services.config);
  const operator = () => assertPlatformOperator(policy, "AI model changes");

  app.get("/api/ai/model-notices", async () => {
    await featureFlags.require("ai_model_notices");
    return aiNotices.notices();
  });

  app.get("/api/platform/ai-model-changes", async () => {
    operator();
    return { running: await aiNotices.status(), changes: await aiNotices.list() };
  });

  app.post("/api/platform/ai-model-changes", { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    operator();
    const change = await aiNotices.announce(parse(changeBody, request.body, "request body"));
    reply.code(201);
    return change;
  });

  app.get("/api/platform/ai-model-changes/:id/evaluation", async (request, reply) => {
    operator();
    const { id } = parse(idParam, request.params, "path parameters");
    reply.header("content-disposition", `attachment; filename="${id}-evaluation.json"`);
    return aiNotices.results(id);
  });

  app.post("/api/platform/ai-model-changes/:id/withdraw", async (request) => {
    operator();
    const { id } = parse(idParam, request.params, "path parameters");
    return aiNotices.withdraw(id);
  });
}
