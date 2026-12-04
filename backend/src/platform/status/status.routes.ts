import type { FastifyInstance } from "fastify";

import { currentTenant } from "../../core/request-context.js";
import type { Services } from "../../services.js";

/**
 * GET /api/status: the status page's content, without signing in (people
 * check it exactly when they cannot sign in). Incidents and maintenance only;
 * no availability figures.
 */
export function registerStatusRoutes(app: FastifyInstance, services: Services): void {
  app.get("/api/status", async (_request, reply) => {
    // private: the answer depends on the site (tenant), so no shared cache may keep it.
    reply.header("Cache-Control", "private, max-age=30");
    return services.status.view(currentTenant()?.id);
  });
}
