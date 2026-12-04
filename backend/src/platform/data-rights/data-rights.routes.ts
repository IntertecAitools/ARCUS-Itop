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

  /**
   * Self-service full export (BKP-13): an administrator starts it, checks on
   * it and downloads the .tar.gz. Scoped to the administrator's customer.
   */
  const tenancyOn = services.config.tenancy?.enabled === true;
  app.post("/api/admin/data-export", async (request, reply) => {
    const body = parse(z.object({ attachments: z.boolean().default(true) }).strict(), request.body ?? {}, "body");
    reply.code(202);
    return services.selfServiceExport.start(tenancyOn, body.attachments);
  });
  app.get("/api/admin/data-export", async () => ({ items: await services.selfServiceExport.list(tenancyOn) }));
  app.get("/api/admin/data-export/:id", async (request) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params, "path parameters");
    return services.selfServiceExport.get(tenancyOn, id);
  });
  app.get("/api/admin/data-export/:id/download", async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params, "path parameters");
    const { job, stream } = await services.selfServiceExport.download(tenancyOn, id);
    reply.header("content-type", "application/gzip");
    reply.header("content-disposition", `attachment; filename="data-export-${job.tenantId || "all"}-${job.requestedAt.slice(0, 10)}.tar.gz"`);
    reply.header("cache-control", "no-store");
    return reply.send(stream);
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
