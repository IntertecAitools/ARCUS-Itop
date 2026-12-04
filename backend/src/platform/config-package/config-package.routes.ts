import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { isPlatformOperator, operatorPolicy } from "../operator.js";
import { ConfigPackageService } from "./config-package.service.js";

const BODY_LIMIT = 8 * 1_048_576;
const sectionIds = z.array(z.string().regex(/^[a-z-]{1,40}$/)).max(20).optional();
const exportBody = z.object({ sections: sectionIds, label: z.string().trim().max(80).optional() }).strict();
const previewBody = z.object({ package: z.unknown(), sections: sectionIds }).strict();
const importBody = z.object({ package: z.unknown(), sections: sectionIds, token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const idParam = z.object({ id: z.string().regex(/^[0-9TZ-]{10,40}-[a-f0-9]{8}$/) });

/**
 * Configuration packages (BKP-15, FUN-19), under /api/admin so only
 * administrators reach them; each works on the administrator's own tenant.
 * All behind the config_packages flag.
 */
export function registerConfigPackageRoutes(app: FastifyInstance, services: Services): void {
  const policy = operatorPolicy(services.config);
  const packages = new ConfigPackageService(services, () => isPlatformOperator(policy));
  const gate = () => services.featureFlags.require("config_packages");
  const base = "/api/admin/config-packages";

  app.get(`${base}/sections`, async () => {
    await gate();
    return { sections: packages.catalogue() };
  });

  app.post(`${base}/export`, async (request, reply) => {
    await gate();
    const body = parse(exportBody, request.body ?? {}, "request body");
    const pkg = await packages.export(body.sections, body.label);
    reply.header("content-disposition", `attachment; filename="config-${pkg.source.label.replace(/[^A-Za-z0-9_-]+/g, "-")}-${pkg.exportedAt.slice(0, 10)}.json"`);
    reply.header("cache-control", "no-store");
    return pkg;
  });

  app.post(`${base}/preview`, { bodyLimit: BODY_LIMIT }, async (request) => {
    await gate();
    const body = parse(previewBody, request.body, "request body");
    return packages.preview(body.package, body.sections);
  });

  app.post(`${base}/import`, { bodyLimit: BODY_LIMIT }, async (request) => {
    await gate();
    const body = parse(importBody, request.body, "request body");
    return packages.import(body.package, body.token, body.sections);
  });

  app.get(`${base}/backups`, async () => {
    await gate();
    return { backups: await packages.backups() };
  });

  app.get(`${base}/backups/:id`, async (request, reply) => {
    await gate();
    const { id } = parse(idParam, request.params, "path parameters");
    reply.header("cache-control", "no-store");
    return packages.backup(id);
  });
}
