import Fastify, { type FastifyInstance } from "fastify";
import multipart from "@fastify/multipart";

import type { Config } from "./config/env.js";
import { publicText, setPublicName } from "./core/public-text.js";
import { AppError } from "./core/errors.js";
import { registerCors } from "./core/cors.js";
import { currentTenant, enterLane } from "./core/request-context.js";
import { registerTracing, Tracer } from "./core/tracing.js";
import { laneOfRequest } from "./itop/lanes.js";
import { registerSecurityHeaders } from "./core/security-headers.js";
import { assertNoDuplicatePaths, modules } from "./config/modules.js";
import { registerHealthRoutes } from "./platform/health/health.routes.js";
import { registerLookupRoutes } from "./platform/lookups/lookups.routes.js";
import { registerMetaRoutes } from "./platform/meta/meta.routes.js";
import { registerAttachmentRoutes } from "./modules/attachments/attachments.routes.js";
import { registerNavigationRoutes } from "./platform/navigation/navigation.routes.js";
import { registerDashboardRoutes } from "./platform/dashboards/dashboards.routes.js";
import { registerObjectRoutes } from "./platform/objects/objects.routes.js";
import { registerHistoryRoutes } from "./platform/history/history.routes.js";
import { registerTransferRoutes } from "./platform/transfer/transfer.routes.js";
import { registerAuth } from "./platform/auth/auth.routes.js";
import { registerUserAdminRoutes } from "./platform/admin/users.routes.js";
import { registerTenantRoutes } from "./platform/tenancy/tenant.routes.js";
import { registerNotificationRoutes } from "./platform/admin/notifications.routes.js";
import { registerAuditRoutes } from "./platform/admin/audit.routes.js";
import { registerAiBudgetRoutes } from "./platform/ai-budget/ai-budget.routes.js";
import { registerStaffAccessRoutes } from "./platform/tenancy/staff-access.routes.js";
import { registerDataRightsRoutes } from "./platform/data-rights/data-rights.routes.js";
import { registerQueryRoutes } from "./platform/queries/queries.routes.js";
import { registerInboxRoutes } from "./platform/inbox/inbox.routes.js";
import { registerPortalRoutes } from "./platform/portal/portal.routes.js";
import { registerEventRoutes } from "./platform/events/index.js";
import { registerApprovalRoutes } from "./platform/approvals/approvals.routes.js";
import { registerApprovalRuleRoutes } from "./platform/approvals/approval-rules.routes.js";
import { registerTranslationRoutes } from "./platform/translations/translations.routes.js";
import { registerBaselineRoutes } from "./platform/baseline/baseline.routes.js";
import { FileActivationOrders, NodeLimit, registerLicensing } from "./platform/licensing/index.js";
import { registerProductRoutes } from "./platform/product-routes.js";
import { registerStatusRoutes } from "./platform/status/status.routes.js";
import { registerIntegrationGuard, registerIntegrations } from "./platform/integrations/index.js";
import { registerAuditTrailHooks } from "./platform/audit-trail/recorder.js";
import { registerAuditTrailRoutes } from "./platform/audit-trail/audit-trail.routes.js";
import { DEFAULT_TENANT_LIMITS, registerTenantRateLimit } from "./platform/tenancy/tenant-limits.js";
import { buildServices, type BuildServicesOptions, type Services } from "./services.js";

export interface BuildAppResult {
  app: FastifyInstance;
  services: Services;
  /** Every route registered, as method + path (the authorisation suite walks them). */
  routes: Array<{ method: string; url: string }>;
}

/**
 * What a client learns of a 5xx. The full error is logged; the answer keeps
 * iTop's own message when iTop answered (a rule it applied, worth showing),
 * but never the BFF's view of the upstream -- iTop's internal URL, the raw
 * socket error, or `details` holding up to 600 characters of a PHP error page.
 */
const PUBLIC_5XX: Partial<Record<AppError["code"], string>> = {
  upstream_unavailable: "The service is unavailable right now. Please try again in a moment.",
  upstream_timeout: "The service took too long to answer. Please try again in a moment.",
  upstream_error: "The request could not be completed. If it keeps happening, tell an administrator.",
  internal_error: "Internal server error.",
};

function publicPayload(error: AppError) {
  const message =
    error.itopCode !== undefined ? publicText(error.message) : (PUBLIC_5XX[error.code] ?? "Internal server error.");
  return {
    error: { code: error.code, message, ...(error.itopCode !== undefined ? { itopCode: error.itopCode } : {}) },
  };
}

export function buildApp(config: Config, options: BuildServicesOptions = {}): BuildAppResult {
  setPublicName(config.publicName ?? "Servicedesk");
  const app = Fastify({
    // A hop count as the function proxy-addr builds for one (Fastify's types
    // leave the number form out): trust the first n hops from the socket.
    trustProxy:
      typeof config.server.trustProxy === "number"
        ? ((hops: number) => (_address: string, hop: number) => hop < hops)(config.server.trustProxy)
        : config.server.trustProxy,
    logger: {
      level: config.server.logLevel,
      // The password is only ever in the outgoing form body, never in a logged
      // object, but redact defensively in case a future change logs the request.
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie", "auth_pwd", "password"],
        censor: "[redacted]",
      },
    },
    // Fastify's default 1MB body limit is generous for field maps and keeps a
    // malformed client from buffering unbounded JSON.
    bodyLimit: 1_048_576,
    // Avoid trusting client-supplied request ids, which end up in logs.
    requestIdHeader: false,
  });

  // OpenTelemetry tracing (OPS-01, TRACING=on): first, so the span covers every other hook.
  if (config.tracing) registerTracing(app, new Tracer(config.tracing, options.tracingFetch));
  const routes: BuildAppResult["routes"] = [];
  app.addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) routes.push({ method, url: route.url });
  });

  registerCors(app, config.corsOrigins);
  registerSecurityHeaders(app);

  // File uploads. Registered before the routes that use it; the per-request
  // limit is enforced in the attachment route, which can report it properly.
  app.register(multipart);

  const services = buildServices(config, {
    ...options,
    logger: options.logger ?? app.log,
  });

  // Platform routes are infrastructure, not business modules: health checks,
  // schema introspection and generic access to any iTop class. They are always
  // on, because every module is built on top of them.
  // First: the guard binds the signed-in user to every request after it.
  registerAuth(app, services);
  // The tamper-evident trail of admin, permission and export requests (SEC-15).
  registerAuditTrailHooks(app, services.auditTrail);
  // Then the lane (itop/lanes.ts): dashboards and exports use their own pool
  // of engine calls, so reporting cannot slow agents (PRF-06).
  app.addHook("onRequest", (request, _reply, done) => {
    const lane = laneOfRequest(request.method, request.url);
    if (lane !== "interactive") enterLane(lane);
    done();
  });
  app.addHook("onClose", async () => services.sessions.close());
  // The outgoing email queue (HA-09): retries in the background.
  if (services.mailOutbox) {
    const outbox = services.mailOutbox;
    app.addHook("onReady", async () => outbox.start());
    app.addHook("onClose", async () => outbox.stop());
  }
  // The engine's emails, taken over SMTP on the internal network.
  if (services.mailRelay) {
    const relay = services.mailRelay;
    app.addHook("onReady", async () => relay.start());
    app.addHook("onClose", async () => relay.stop());
  }
  // Internal SLOs (HA-10): every answer's route, status and time.
  app.addHook("onResponse", async (request, reply) => {
    services.slo.record(request.routeOptions.url, reply.statusCode, reply.elapsedTime);
  });
  // SIEM export (SEC-16): send what is still queued before the process ends.
  if (services.siem) {
    const siem = services.siem;
    app.addHook("onClose", async () => siem.close());
  }
  // Then the public API's own guard (bearer tokens), which binds the API
  // client and its tenant the way the sign-in guard binds a user.
  registerIntegrationGuard(app, services);
  // Then each tenant's request budget (PRF-07), once the tenant is bound.
  registerTenantRateLimit(app, config.tenantLimits ?? DEFAULT_TENANT_LIMITS);
  // Then the licence guard (LICENSING=warn|enforce; not loaded when off):
  // read-only mode needs the caller and tenant the sign-in guard bound.
  if (services.licensing) {
    registerLicensing(app, services.licensing, {
      platformLogins: config.tenancy?.platformLogins ?? [],
      lineage: (cls) => services.schema.lineage(cls),
      savedQueryClass: (id) => services.queries.recordTypeOf(id),
      ...(services.licenceUsage ? { usage: services.licenceUsage } : {}),
      ...(services.licenceDesk ? { desk: { ...services.licenceDesk, tenants: services.tenantStore } } : {}),
      activation: {
        version: config.licensing!.version,
        ...(config.licensing!.releaseDate ? { releaseDate: config.licensing!.releaseDate } : {}),
        ...(config.licensing!.clusterId ? { clusterId: config.licensing!.clusterId } : {}),
        ...(config.licensing!.activationUrl ? { activationUrl: config.licensing!.activationUrl } : {}),
        ...(config.licensing!.revocationUrl ? { revocationUrl: config.licensing!.revocationUrl } : {}),
        ...(config.licensing!.names ? { company: config.licensing!.names.company } : {}),
        ...(options.licenceFetch ? { fetch: options.licenceFetch } : {}),
      },
      ...(config.licensing!.activationService
        ? { activationService: { orders: options.activationOrders ?? new FileActivationOrders(config.licensing!.activationService.ordersFile) } }
        : {}),
    });
  }

  registerHealthRoutes(app, services);
  registerStatusRoutes(app, services);
  registerMetaRoutes(app, services);
  registerNavigationRoutes(app, services);
  registerDashboardRoutes(app, services);
  registerObjectRoutes(app, services);
  registerHistoryRoutes(app, services);
  registerTransferRoutes(app, services);
  registerUserAdminRoutes(app, services);
  registerTenantRoutes(app, services);
  registerNotificationRoutes(app, services);
  registerAuditRoutes(app, services);
  registerAuditTrailRoutes(app, services);
  registerAiBudgetRoutes(app, services);
  registerStaffAccessRoutes(app, services);
  registerDataRightsRoutes(app, services);
  registerQueryRoutes(app, services);
  registerInboxRoutes(app, services);
  registerPortalRoutes(app, services);
  registerApprovalRoutes(app, services);
  registerApprovalRuleRoutes(app, services);
  registerTranslationRoutes(app, services.translations);
  registerBaselineRoutes(app, services.baseline);
  if (services.events) {
    const licensing = services.licensing;
    const nodes = licensing ? new NodeLimit(licensing, options.licenceClock) : undefined;
    registerEventRoutes(app, services.events, {
      worker: services.config.events?.worker !== false,
      // LIC-08: the licence's monitored-node limit, with the licence module on.
      ...(licensing && nodes ? { admit: (batch) => nodes.admit(licensing.scopeFor(currentTenant()?.id), batch) } : {}),
    });
  }
  registerLookupRoutes(app, services);
  registerAttachmentRoutes(app, services);
  // Feature flags, configuration packages, field encryption, orders,
  // evaluations, migration, AI notices, tenant restore (platform/product-routes.ts).
  registerProductRoutes(app, services);
  registerIntegrations(app, services);

  // Business modules come from the registry — this file never names one.
  // Adding a module is one entry in src/config/modules.ts and nothing here.
  assertNoDuplicatePaths();
  for (const module of modules) {
    // With licensing on, its routes are remembered under the module's feature (edition gating).
    if (services.licensing) services.licensing.withModuleFeature(module.feature, () => module.register(app, services));
    else module.register(app, services);
    app.log.debug({ module: module.id, basePath: module.basePath }, "module registered");
  }

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: {
        code: "not_found",
        message: `No route for ${request.method} ${request.url}.`,
      },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      // 4xx is the caller's problem and only worth a debug line; 5xx is ours.
      const logLine = { err: error, code: error.code, itopCode: error.itopCode };
      if (error.status >= 500) {
        request.log.error(logLine, error.message);
      } else {
        request.log.debug(logLine, error.message);
      }
      const retryAfter = (error.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds;
      if (error.code === "rate_limited" && typeof retryAfter === "number") {
        reply.header("Retry-After", String(retryAfter));
      }
      if (error.status >= 500) {
        reply.code(error.status).send(publicPayload(error));
      } else {
        const payload = error.toPayload();
        payload.error.message = publicText(payload.error.message);
        reply.code(error.status).send(payload);
      }
      return;
    }

    // Fastify's own errors (malformed JSON body, unsupported media type) carry a
    // statusCode; anything else is an unexpected throw and becomes a 500.
    const fastifyError = error as { statusCode?: unknown; message?: unknown };
    const status =
      typeof fastifyError.statusCode === "number" ? fastifyError.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, "Unhandled error");
    }

    // Keep the code in step with the status, so a 413 from the body limit or a
    // 415 from the content-type parser does not read as a generic 400.
    const code =
      status >= 500
        ? "internal_error"
        : ({ 404: "not_found", 413: "payload_too_large", 415: "unsupported_media_type" } as const)[
            status as 404 | 413 | 415
          ] ?? "bad_request";

    reply.code(status).send({
      error: {
        code,
        // Never leak an internal stack or message to the client on a 500.
        message:
          status >= 500
            ? "Internal server error."
            : typeof fastifyError.message === "string"
              ? fastifyError.message
              : "Bad request.",
      },
    });
  });

  return { app, services, routes };
}
