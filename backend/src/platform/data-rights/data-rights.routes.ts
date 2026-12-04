import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { AppError } from "../../core/errors.js";
import { currentTenant } from "../../core/request-context.js";
import { idParam, parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { CORRECTABLE_FIELDS } from "./subject-requests.js";

const idOnly = z.object({ id: idParam });

const correction = z
  .object(Object.fromEntries(CORRECTABLE_FIELDS.map((f) => [f, z.string().max(255).optional()])) as Record<(typeof CORRECTABLE_FIELDS)[number], z.ZodOptional<z.ZodString>>)
  .strict();

const erasure = z.object({ confirm: z.string().max(40), dryRun: z.boolean().default(true) }).strict();

/**
 * Retention and data subject requests. Under /api/admin, so the auth guard
 * keeps them to administrators; the tenant guard keeps a customer's
 * administrator to their own people.
 */
export function registerDataRightsRoutes(app: FastifyInstance, services: Services): void {
  const { retention, subjectRequests } = services;

  app.addHook("onReady", async () => retention.start());
  app.addHook("onClose", async () => retention.stop());

  /** The rules and what each would remove now. Changes nothing. */
  app.get("/api/admin/retention", async () => ({ policy: retention.policy, report: await retention.run(true) }));

  /**
   * Expires the platform's own records now. Those tables serve every
   * customer, so only the platform's operator (no tenant bound) may run it.
   */
  app.post("/api/admin/retention/run", async () => {
    if (currentTenant()) throw new AppError("forbidden", "Retention runs for the whole platform; ask the platform operator.");
    return retention.run(false);
  });

  app.get("/api/admin/data-subjects", async (request) => {
    const { email } = parse(z.object({ email: z.string().min(3).max(255) }), request.query, "query");
    return { items: await subjectRequests.find(email) };
  });

  app.get("/api/admin/data-subjects/:id/export", async (request, reply) => {
    const { id } = parse(idOnly, request.params, "path parameters");
    const bundle = await subjectRequests.export(Number(id));
    reply.header("content-disposition", `attachment; filename="person-${Number(id)}-${bundle.generatedAt.slice(0, 10)}.json"`);
    reply.header("cache-control", "no-store");
    return bundle;
  });

  app.patch("/api/admin/data-subjects/:id", async (request) => {
    const { id } = parse(idOnly, request.params, "path parameters");
    const fields = parse(correction, request.body ?? {}, "body");
    return subjectRequests.correct(Number(id), fields);
  });

  /** Anonymises the person. A dry run (the default) only reports what would change. */
  app.post("/api/admin/data-subjects/:id/erase", async (request) => {
    const { id } = parse(idOnly, request.params, "path parameters");
    const body = parse(erasure, request.body ?? {}, "body");
    return subjectRequests.anonymise(Number(id), body);
  });
}
