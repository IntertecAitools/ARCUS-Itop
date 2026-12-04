import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { badRequest } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { EVENT_TYPES, SCOPES } from "./resources.js";
import { registerWebhookRoutes } from "./webhook.routes.js";

const BASE = "/api/admin/integrations";

const clientInput = z
  .object({
    name: z.string().max(100).optional(),
    description: z.string().max(500).optional(),
    scopes: z.array(z.string().max(64)).max(50).optional(),
    rateLimitPerMinute: z.number().int().optional(),
    ipAllowList: z.array(z.string().max(64)).max(50).optional(),
    status: z.enum(["active", "disabled"]).optional(),
  })
  .strict();

const idParam = z.object({ id: z.string().regex(/^cli_[0-9a-f]{24}$/) });

/**
 * Administration of integrations (SEC-14, FUN-17): API clients and webhooks
 * of the administrator's own tenant. The sign-in guard keeps /api/admin/ to
 * administrators. A platform operator (unscoped) names the tenant with
 * ?tenant=<id>.
 */
export function registerIntegrationAdminRoutes(app: FastifyInstance, services: Services): void {
  const integrations = services.integrations!;
  const { clients } = integrations;

  /** The tenant to act on; undefined lists every tenant's (platform operator, reads only). */
  async function tenantOf(request: FastifyRequest, forWrite: boolean): Promise<string | undefined> {
    if (!services.tenancy.enabled) return "";
    const bound = currentTenant();
    if (bound) return bound.id;
    const named = (request.query as { tenant?: unknown } | undefined)?.tenant;
    if (typeof named !== "string" || !named) {
      if (forWrite) throw badRequest("Name the tenant this is for: ?tenant=<id>.");
      return undefined;
    }
    if (!(await services.tenantStore.list()).some((t) => t.id === named)) throw badRequest(`No tenant "${named}".`);
    return named;
  }
  const writeTenant = async (request: FastifyRequest) => (await tenantOf(request, true))!;
  const by = () => currentCaller()?.login ?? "admin";

  const audit = (request: FastifyRequest, detail: string) =>
    services.signInAudit.record({ event: "api_client_changed", login: by(), method: "admin", address: request.ip, detail });

  app.get(`${BASE}/options`, async () => ({
    publicApi: integrations.config.publicApi,
    scopes: Object.entries(SCOPES).map(([id, description]) => ({ id, description })),
    events: EVENT_TYPES,
    defaultRateLimitPerMinute: integrations.config.defaultRateLimitPerMinute,
    tokenTtlSeconds: integrations.config.tokenTtlSeconds,
    teams: integrations.teams ? { enabled: true, appId: integrations.teams.appId } : { enabled: false },
  }));

  app.get(`${BASE}/clients`, async (request) => ({ data: await clients.list(await tenantOf(request, false)) }));

  app.post(`${BASE}/clients`, async (request, reply) => {
    const body = parse(clientInput, request.body, "request body");
    const { client, clientSecret } = await clients.create(await writeTenant(request), body, by());
    await audit(request, `API client ${client.id} (${client.name}) created with ${client.scopes.join(" ")}`);
    reply.code(201);
    return { data: client, clientSecret };
  });

  app.get(`${BASE}/clients/:id`, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    return { data: await clients.get(id, await tenantOf(request, false)) };
  });

  app.patch(`${BASE}/clients/:id`, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const body = parse(clientInput, request.body, "request body");
    const client = await clients.update(id, await tenantOf(request, false), body, by());
    await audit(request, `API client ${id} updated: ${Object.keys(body).join(", ") || "nothing"}`);
    return { data: client };
  });

  app.post(`${BASE}/clients/:id/rotate-secret`, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const { client, clientSecret } = await clients.rotateSecret(id, await tenantOf(request, false), by());
    await audit(request, `API client ${id} secret rotated`);
    return { data: client, clientSecret };
  });

  app.delete(`${BASE}/clients/:id`, async (request, reply) => {
    const { id } = parse(idParam, request.params, "path");
    await clients.remove(id, await tenantOf(request, false));
    await audit(request, `API client ${id} removed`);
    reply.code(204);
  });

  // Webhooks of the tenant; a platform operator names it with ?tenant=.
  const tenantCache = new WeakMap<FastifyRequest, string>();
  app.addHook("preHandler", async (request) => {
    if (request.routeOptions.url?.startsWith(`${BASE}/webhooks`)) tenantCache.set(request, await writeTenant(request));
  });
  registerWebhookRoutes(app, services, {
    base: `${BASE}/webhooks`,
    tenantOf: (request) => {
      const tenant = tenantCache.get(request);
      if (tenant === undefined) throw badRequest("Name the tenant this is for: ?tenant=<id>.");
      return tenant;
    },
    by,
  });
}
