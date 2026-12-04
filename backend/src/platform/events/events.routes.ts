import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { AppError } from "../../core/errors.js";
import type { EventIntakeService } from "./events.service.js";
import { parseEvents } from "./events.service.js";
import type { InboundEvent } from "./event-queue.js";

/** The ingest path: answered without a session (auth.routes.ts PUBLIC_PATHS), with the token instead. */
export const EVENTS_INGEST_PATH = "/api/events/ingest";

function tokenMatches(request: FastifyRequest, token: string): boolean {
  const header = request.headers.authorization ?? "";
  const given = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() ?? String(request.headers["x-events-token"] ?? "");
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/events/ingest: monitoring tools send alerts here (ARC-17).
 * Answers 202 once the events are in the durable queue, 429 with Retry-After
 * when the queue is full. GET /api/admin/events: the queue's state, for
 * administrators.
 */
export function registerEventRoutes(
  app: FastifyInstance,
  events: EventIntakeService,
  options: {
    worker?: boolean;
    /** The licence's monitored-node limit (LIC-08): keeps the events that may be taken. */
    admit?: (events: InboundEvent[]) => Promise<{ events: InboundEvent[]; refusedNodes: string[] }>;
  } = {},
): void {
  app.post(EVENTS_INGEST_PATH, async (request, reply) => {
    if (!tokenMatches(request, events.config.token)) throw new AppError("unauthorized", "A valid event token is required.");
    let batch = parseEvents(request.body);
    let refusedNodes: string[] = [];
    if (options.admit) ({ events: batch, refusedNodes } = await options.admit(batch));
    const result = await events.accept(batch);
    reply.code(202);
    return refusedNodes.length ? { ...result, refusedNodes } : result;
  });

  app.get("/api/admin/events", async () => events.stats());
  // The event console (FUN-05): faults and the incident each feeds.
  app.get("/api/admin/events/correlations", async (request) => {
    const limit = Number((request.query as { limit?: string } | undefined)?.limit ?? 50);
    return { items: await events.correlations(Number.isFinite(limit) ? Math.max(1, Math.min(500, limit)) : 50) };
  });

  app.addHook("onReady", async () => {
    await events.ready();
    if (options.worker !== false) events.start();
  });
  app.addHook("onClose", async () => events.stop());
}
