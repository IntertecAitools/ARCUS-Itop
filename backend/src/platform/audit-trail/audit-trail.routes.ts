import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { currentTenant } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  before: z.coerce.number().int().min(1).optional(),
  category: z.enum(["sign_in", "admin", "permission", "export", "ai"]).optional(),
});

/**
 * The audit trail for administrators (the guard keeps /api/admin/ to them).
 * A tenant's administrator sees their tenant's entries only; the chain check
 * covers the whole trail, since that is what the hashes link.
 */
export function registerAuditTrailRoutes(app: FastifyInstance, services: Services): void {
  const { auditTrail } = services;

  app.get("/api/admin/audit-trail", async (request) => {
    const query = parse(listQuery, request.query, "query parameters");
    const tenant = currentTenant();
    const entries = await auditTrail.list({ ...query, ...(tenant ? { tenant: tenant.id } : {}) });
    return { entries };
  });

  app.get("/api/admin/audit-trail/verify", async () => auditTrail.verify());
}
