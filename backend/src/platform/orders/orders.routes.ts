import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { EDITIONS } from "../licensing/editions.js";
import { assertPlatformOperator, operatorPolicy } from "../operator.js";
import { BILLING } from "./orders.js";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tenantId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, "A tenant id is 2 to 40 lower-case letters, digits and dashes.");
const orderBody = z
  .object({
    customer: z.string().trim().min(1).max(200),
    orderRef: z.string().trim().max(64).default(""),
    tenant: z
      .object({
        id: tenantId,
        name: z.string().trim().max(200).optional(),
        domains: z.array(z.string().trim().min(1).max(253)).max(20),
        orgIds: z.array(z.number().int().positive()).max(200).optional(),
      })
      .strict(),
    edition: z.enum(EDITIONS),
    agents: z.number().int().min(1).max(1_000_000),
    termYears: z.number().int().min(1).max(5),
    startDate: day,
    currency: z.string().regex(/^[A-Z]{3}$/),
    totalMinor: z.number().int().min(0).max(1e13),
    billing: z.enum(BILLING),
    billingEmail: z.string().email().max(255),
  })
  .strict();
const renewBody = z
  .object({
    termYears: z.number().int().min(1).max(5),
    totalMinor: z.number().int().min(0).max(1e13),
    billing: z.enum(BILLING).optional(),
    orderRef: z.string().trim().max(64).optional(),
    agents: z.number().int().min(1).max(1_000_000).optional(),
    edition: z.enum(EDITIONS).optional(),
  })
  .strict();
const idParam = z.object({ id: z.string().regex(/^ORD-\d{4}-\d{4,}$/) });
const dryRunBody = z.object({ dryRun: z.boolean().default(true) }).strict();

/** Orders (SAS-03): platform operators only, behind the order_to_cash flag. */
export function registerOrderRoutes(app: FastifyInstance, services: Services): void {
  const { orders, featureFlags } = services;
  const policy = operatorPolicy(services.config);
  const gate = async () => {
    assertPlatformOperator(policy, "Orders");
    await featureFlags.require("order_to_cash");
  };
  const interval = services.config.product?.orders.checkIntervalMs ?? 0;
  app.addHook("onReady", async () => orders.start(interval));
  app.addHook("onClose", async () => orders.stop());

  app.get("/api/platform/orders", async () => {
    await gate();
    return { orders: await orders.list() };
  });

  app.get("/api/platform/orders/:id", async (request) => {
    await gate();
    const { id } = parse(idParam, request.params, "path parameters");
    return orders.get(id);
  });

  app.post("/api/platform/orders", async (request, reply) => {
    await gate();
    const body = parse(orderBody, request.body, "request body");
    const order = await orders.create(body);
    reply.code(201);
    return order;
  });

  app.post("/api/platform/orders/:id/renew", async (request, reply) => {
    await gate();
    const { id } = parse(idParam, request.params, "path parameters");
    const body = parse(renewBody, request.body, "request body");
    const order = await orders.renew(id, body);
    reply.code(201);
    return order;
  });

  /** The renewal reminders due today; sends them unless dryRun (the default). */
  app.post("/api/platform/orders/reminders", async (request) => {
    await gate();
    const { dryRun } = parse(dryRunBody, request.body ?? {}, "request body");
    return orders.runReminders(dryRun);
  });
}
