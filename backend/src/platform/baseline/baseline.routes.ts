import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { runAsServiceAccount } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { BaselineService } from "./baseline.service.js";
import {
  ARTICLES,
  CATALOG,
  NOTIFICATION_TEMPLATES,
  PRIORITY_LABELS,
  PRIORITY_MATRIX,
  SLA_TEMPLATES,
} from "./content.js";

const applyBody = z
  .object({
    orgId: z.number().int().positive().optional(),
    notifications: z.boolean().optional(),
  })
  .default({});

/**
 * GET  /api/admin/baseline         what the baseline holds (matrix, SLAs, catalogue, articles, templates)
 * POST /api/admin/baseline/apply   applies it; safe to repeat (only what is missing is created)
 * POST /api/admin/baseline/notifications   only its notification rules; safe to repeat
 */
export function registerBaselineRoutes(app: FastifyInstance, baseline: BaselineService): void {
  app.get("/api/admin/baseline", async () => ({
    priorityMatrix: PRIORITY_MATRIX,
    priorities: PRIORITY_LABELS,
    slas: SLA_TEMPLATES,
    catalog: CATALOG,
    articles: ARTICLES.map(({ key, category, title, summary }) => ({ key, category, title, summary })),
    notificationTemplates: NOTIFICATION_TEMPLATES,
  }));

  app.post("/api/admin/baseline/apply", async (request) => {
    const input = parse(applyBody, request.body ?? {}, "request body");
    return runAsServiceAccount(() => baseline.apply(input));
  });

  app.post("/api/admin/baseline/notifications", async () => runAsServiceAccount(() => baseline.applyNotificationRules()));
}
