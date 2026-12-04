import type { FastifyInstance } from "fastify";

import { AppError } from "../../core/errors.js";
import type { Services } from "../../services.js";
import { summaryLines } from "../slo/slo.recorder.js";

export function registerHealthRoutes(app: FastifyInstance, services: Services): void {
  /** Liveness: does not touch iTop, so it stays up when the backend is down. */
  app.get("/health", async () => ({
    status: "ok",
    service: "intertec-backend",
    schemaClasses: services.schema.classNames.length,
    schemaDiagnostics: services.schema.diagnostics.length,
    uptimeSeconds: Math.round(process.uptime()),
  }));

  /**
   * Engine calls in flight and queued per lane (itop/lanes.ts), and the
   * event-intake queue's depth: what an autoscaler or an alert watches
   * (PRF-06, PRF-09, ARC-17). No engine call, no personal data.
   */
  app.get("/health/lanes", async () => ({
    lanes: services.client.laneStats(),
    ...(services.events ? { events: await services.events.stats() } : {}),
  }));

  /**
   * Readiness: proves the BFF can actually reach iTop and authenticate.
   * Returns 503 rather than throwing so a load balancer gets a clean signal.
   */
  app.get("/health/upstream", async (request, reply) => {
    const startedAt = Date.now();
    try {
      const authorized = await services.client.checkCredentials();
      const latencyMs = Date.now() - startedAt;

      if (!authorized) {
        reply.code(503);
        return {
          status: "unauthorized",
          latencyMs,
          hint:
            'iTop rejected the configured credentials. Check ITOP_USER/ITOP_PASSWORD, and ' +
            'that the account holds the "REST Services User" profile -- ' +
            "secure_rest_services defaults to true.",
        };
      }

      return { status: "ok", latencyMs };
    } catch (error) {
      reply.code(503);
      // The engine's address and the raw socket error go to the log, not to
      // whoever asked: this route needs no sign-in (SEC-11).
      request.log.warn({ err: error }, "Upstream health check failed");
      return { status: "unreachable", latencyMs: Date.now() - startedAt };
    }
  });

  /**
   * The internal SLO figures (HA-10) for the last `minutes` complete minutes
   * (1-60, default 1): request count, 5xx, response-time percentiles. Like
   * the two above, not published to the internet (nginx passes /api/ only);
   * the server's arcus-slo job reads it inside the container every minute.
   * `format=lines` answers `name value` lines for shell scripts.
   */
  app.get("/health/slo", async (request, reply) => {
    const query = request.query as { minutes?: string; format?: string };
    const minutes = Math.min(60, Math.max(1, Number.parseInt(query.minutes ?? "1", 10) || 1));
    const summary = services.slo.summary(minutes);
    if (query.format === "lines") {
      reply.type("text/plain; charset=utf-8");
      return summaryLines(summary);
    }
    return summary;
  });
}
