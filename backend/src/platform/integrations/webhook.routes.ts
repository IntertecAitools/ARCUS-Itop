import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { intParam, parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import type { Scope } from "./resources.js";

const input = z
  .object({
    url: z.string().max(2_000).optional(),
    description: z.string().max(500).optional(),
    events: z.array(z.string().max(64)).max(100).optional(),
    format: z.enum(["standard", "teams"]).optional(),
    status: z.enum(["active", "disabled"]).optional(),
  })
  .strict();

const idParam = z.object({ id: z.string().regex(/^wh_[0-9a-f]{24}$/) });

/**
 * Webhook management, mounted twice: for administrators in the app
 * (/api/admin/integrations/webhooks) and for integrations with the
 * `webhooks:manage` scope (/api/public/v1/webhooks). Both work on one
 * tenant's subscriptions only.
 */
export function registerWebhookRoutes(
  app: FastifyInstance,
  services: Services,
  options: {
    base: string;
    scope?: Scope;
    tenantOf: (request: FastifyRequest) => string;
    by: (request: FastifyRequest) => string;
  },
): void {
  const webhooks = services.integrations!.webhooks;
  const { base, tenantOf, by } = options;
  const config = options.scope ? { config: { scope: options.scope } } : {};

  const audit = (request: FastifyRequest, detail: string) =>
    services.signInAudit.record({
      event: "webhook_changed",
      login: by(request),
      method: options.scope ? "api" : "admin",
      address: request.ip,
      detail,
    });

  app.get(base, config, async (request) => ({ data: await webhooks.list(tenantOf(request)) }));

  app.post(base, config, async (request, reply) => {
    const body = parse(input, request.body, "request body");
    const { webhook, secret } = await webhooks.create(tenantOf(request), body, by(request));
    await audit(request, `Webhook ${webhook.id} created for ${webhook.url}`);
    reply.code(201);
    return { data: webhook, secret };
  });

  app.get(`${base}/:id`, config, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    return { data: await webhooks.get(tenantOf(request), id) };
  });

  app.patch(`${base}/:id`, config, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const body = parse(input, request.body, "request body");
    const webhook = await webhooks.update(tenantOf(request), id, body, by(request));
    await audit(request, `Webhook ${id} updated`);
    return { data: webhook };
  });

  app.delete(`${base}/:id`, config, async (request, reply) => {
    const { id } = parse(idParam, request.params, "path");
    await webhooks.remove(tenantOf(request), id);
    await audit(request, `Webhook ${id} removed`);
    reply.code(204);
  });

  app.post(`${base}/:id/rotate-secret`, config, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const { webhook, secret } = await webhooks.rotateSecret(tenantOf(request), id, by(request));
    await audit(request, `Webhook ${id} secret rotated`);
    return { data: webhook, secret };
  });

  app.post(`${base}/:id/ping`, config, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    return { data: await webhooks.ping(tenantOf(request), id) };
  });

  app.get(`${base}/:id/deliveries`, config, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const { limit } = parse(z.object({ limit: intParam(1, 200, 50) }), request.query, "query");
    return { data: await webhooks.deliveries(tenantOf(request), id, limit) };
  });

  app.post(`${base}/:id/deliveries/:deliveryId/redeliver`, config, async (request) => {
    const { id, deliveryId } = parse(
      idParam.extend({ deliveryId: z.string().regex(/^msg_[0-9a-f]{24}$/) }),
      request.params,
      "path",
    );
    return { data: await webhooks.redeliver(tenantOf(request), id, deliveryId) };
  });
}
