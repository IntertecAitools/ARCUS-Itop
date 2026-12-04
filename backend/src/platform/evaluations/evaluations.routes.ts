import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { assertPlatformOperator, operatorPolicy } from "../operator.js";

const tenantParam = z.object({ tenant: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/) });
const startBody = z
  .object({
    tenantId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, "A tenant id is 2 to 40 lower-case letters, digits and dashes."),
    company: z.string().trim().min(1).max(150),
    domains: z.array(z.string().trim().min(1).max(253)).min(1).max(5),
    contactEmail: z.string().email().max(255),
    demoData: z.boolean().optional(),
  })
  .strict();

/** Evaluation tenants (SAS-05): platform operators only, behind the evaluation_tenants flag. */
export function registerEvaluationRoutes(app: FastifyInstance, services: Services): void {
  const { evaluations, featureFlags } = services;
  const policy = operatorPolicy(services.config);
  const gate = async () => {
    assertPlatformOperator(policy, "Evaluation tenants");
    await featureFlags.require("evaluation_tenants");
  };
  const interval = services.config.product?.evaluation.checkIntervalMs ?? 0;
  app.addHook("onReady", async () => evaluations.startTimer(interval));
  app.addHook("onClose", async () => evaluations.stop());

  app.get("/api/platform/evaluations", async () => {
    await gate();
    return { evaluations: await evaluations.list() };
  });

  app.post("/api/platform/evaluations", async (request, reply) => {
    await gate();
    const body = parse(startBody, request.body, "request body");
    const evaluation = await evaluations.start(body);
    reply.code(201);
    return evaluation;
  });

  app.post("/api/platform/evaluations/:tenant/extend", async (request) => {
    await gate();
    const { tenant } = parse(tenantParam, request.params, "path parameters");
    const { days } = parse(z.object({ days: z.number().int().min(1).max(30) }).strict(), request.body, "request body");
    return evaluations.extend(tenant, days);
  });

  app.post("/api/platform/evaluations/:tenant/convert", async (request) => {
    await gate();
    const { tenant } = parse(tenantParam, request.params, "path parameters");
    return evaluations.convert(tenant);
  });

  /** Warns and switches off what is due; a dry run (the default) only lists it. */
  app.post("/api/platform/evaluations/sweep", async (request) => {
    await gate();
    const { dryRun } = parse(z.object({ dryRun: z.boolean().default(true) }).strict(), request.body ?? {}, "request body");
    return evaluations.sweep(dryRun);
  });
}
