import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { AppError } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";

const RequestBody = z.object({
  tenantId: z.string().min(1).max(64),
  reason: z.string().max(1_000),
  hours: z.number().int(),
});
const Id = z.object({ id: z.string().uuid() });

/**
 * Just-in-time staff access (DPP-11): platform operators ask for, approve,
 * deny and revoke time-limited access to one customer's data. Only on the
 * platform's own address (no tenant bound), only for PLATFORM_LOGINS, and
 * under /api/admin so the guard keeps it to administrators.
 */
export function registerStaffAccessRoutes(app: FastifyInstance, services: Services): void {
  const { staffAccess, tenancy } = services;

  const operator = (): string => {
    const caller = currentCaller();
    if (!caller || !tenancy.isPlatformLogin(caller.login) || currentTenant()) {
      throw new AppError("forbidden", "Only platform operators, on the platform's own address, manage staff access.");
    }
    return caller.login;
  };
  const audit = (request: FastifyRequest) => request.log;

  app.get("/api/admin/staff-access", async () => {
    operator();
    return { mode: staffAccess.config.mode, maxHours: staffAccess.config.maxHours, grants: await staffAccess.list() };
  });

  app.post("/api/admin/staff-access", async (request, reply) => {
    const login = operator();
    const body = parse(RequestBody, request.body, "body");
    const grant = await staffAccess.request(
      body,
      login,
      async (id) => (await tenancy.tenants()).some((t) => t.id === id),
      audit(request),
    );
    reply.code(201);
    return grant;
  });

  for (const [action, approve] of [["approve", true], ["deny", false]] as const) {
    app.post(`/api/admin/staff-access/:id/${action}`, async (request) => {
      const login = operator();
      const { id } = parse(Id, request.params, "path");
      return staffAccess.decide(id, approve, login, audit(request));
    });
  }

  app.post("/api/admin/staff-access/:id/revoke", async (request) => {
    const login = operator();
    const { id } = parse(Id, request.params, "path");
    return staffAccess.revoke(id, login, audit(request));
  });
}
