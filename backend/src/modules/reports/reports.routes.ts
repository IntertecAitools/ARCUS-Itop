import type { FastifyInstance } from "fastify";

import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { csatQuerySchema, reportScheduleSchema, scheduleIdSchema } from "./reports.schemas.js";

/**
 * Reporting: customer satisfaction for the staff dashboard, and report
 * schedules that email built-in reports. Schedules are under /api/admin/,
 * which only administrators pass; the background sender starts with the
 * server when REPORT_SCHEDULES is on.
 */
export function registerReportRoutes(app: FastifyInstance, services: Services): void {
  const { csat, reportSchedules } = services;

  app.addHook("onReady", async () => reportSchedules.start());
  app.addHook("onClose", async () => reportSchedules.stop());

  app.get("/api/dashboard/csat", async (request) => {
    const query = parse(csatQuerySchema, request.query, "query parameters");
    return csat.summary(query.days);
  });

  app.get("/api/admin/report-schedules", async () => reportSchedules.list());

  app.post("/api/admin/report-schedules", async (request, reply) => {
    const body = parse(reportScheduleSchema, request.body, "request body");
    const created = await reportSchedules.create(body);
    return reply.code(201).send(created);
  });

  app.get("/api/admin/report-schedules/:id", async (request) => {
    const { id } = parse(scheduleIdSchema, request.params, "path parameters");
    return reportSchedules.get(id);
  });

  app.put("/api/admin/report-schedules/:id", async (request) => {
    const { id } = parse(scheduleIdSchema, request.params, "path parameters");
    const body = parse(reportScheduleSchema, request.body, "request body");
    return reportSchedules.update(id, body);
  });

  app.delete("/api/admin/report-schedules/:id", async (request, reply) => {
    const { id } = parse(scheduleIdSchema, request.params, "path parameters");
    await reportSchedules.remove(id);
    return reply.code(204).send();
  });

  /** Emails the report now; the regular slots are unchanged. */
  app.post("/api/admin/report-schedules/:id/send", async (request) => {
    const { id } = parse(scheduleIdSchema, request.params, "path parameters");
    return reportSchedules.sendNow(id);
  });
}
