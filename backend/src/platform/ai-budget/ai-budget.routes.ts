import type { FastifyInstance } from "fastify";

import { currentTenant } from "../../core/request-context.js";
import type { Services } from "../../services.js";

/**
 * The AI allowance and what has been used of it this month, for the
 * request's tenant. Under /api/admin, so the auth guard keeps it to
 * administrators.
 */
export function registerAiBudgetRoutes(app: FastifyInstance, services: Services): void {
  app.get("/api/admin/ai-usage", async () => services.aiBudget.report(currentTenant()?.id ?? ""));
}
