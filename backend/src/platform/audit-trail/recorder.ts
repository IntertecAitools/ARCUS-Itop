import type { FastifyInstance, FastifyRequest } from "fastify";

import { currentCaller, currentTenant, type Caller, type TenantScope } from "../../core/request-context.js";
import type { SignInAudit, SignInAuditEntry, SignInEvent } from "../auth/sign-in-audit.js";
import type { AuditCategory, AuditOutcome, AuditTrail } from "./audit-trail.js";

/**
 * Which audit category a request belongs to, by the route that answered it
 * (as registered, never the raw URL). Undefined: not audited here.
 *
 * - export: any route that hands out data in bulk (".../export"), read or write;
 * - permission: accounts, profiles, staff-access grants, API clients and their
 *   tokens, and generic writes to the engine's user and profile classes;
 * - admin: every other change under /api/admin/ and /api/platform/.
 */
export function auditCategoryOf(method: string, route: string | undefined, params: Record<string, unknown> = {}): AuditCategory | undefined {
  if (!route) return undefined;
  if (/\/export(\/|$)/.test(route)) return "export";
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return undefined;
  if (/^\/api\/admin\/(users|profiles|staff-access|integrations)(\/|$)/.test(route)) return "permission";
  if (route.startsWith("/api/objects/:class")) {
    const cls = String(params["class"] ?? "");
    // The engine's account and profile classes (not UserRequest, a ticket).
    if (/^(User(Local|External|LDAP|Token|Internal|Remote)?|URP_\w+)$/.test(cls)) return "permission";
    return undefined;
  }
  if (route.startsWith("/api/admin/") || route.startsWith("/api/platform/")) return "admin";
  return undefined;
}

function outcomeOf(status: number): AuditOutcome {
  if (status < 400) return "ok";
  if (status === 401 || status === 403) return "refused";
  return "error";
}

/** Body field names (never values), and the access values a permission change sets. */
function detailOf(request: FastifyRequest, category: AuditCategory, status: number): Record<string, unknown> {
  const detail: Record<string, unknown> = { status };
  const body = request.body;
  if (body && typeof body === "object" && !Array.isArray(body) && !Buffer.isBuffer(body)) {
    const record = body as Record<string, unknown>;
    detail["fields"] = Object.keys(record).sort().slice(0, 50);
    if (category === "permission") {
      for (const name of ["profiles", "allowedOrgIds", "status", "scopes", "tenant", "hours"]) {
        const value = record[name];
        if (value !== undefined && (typeof value !== "object" || Array.isArray(value))) detail[name] = value;
      }
    }
  }
  return detail;
}

/**
 * Records admin, permission and export requests in the audit trail once
 * they are answered, refused ones included. Registered after the sign-in
 * guard; the caller is captured before the handler runs, since the answer
 * hook may run outside the request's context.
 */
export function registerAuditTrailHooks(app: FastifyInstance, trail: AuditTrail): void {
  const who = new WeakMap<FastifyRequest, { caller?: Caller; tenant?: TenantScope }>();
  app.addHook("preHandler", (request, _reply, done) => {
    who.set(request, { caller: currentCaller(), tenant: currentTenant() });
    done();
  });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url;
    const params = (request.params ?? {}) as Record<string, unknown>;
    const category = auditCategoryOf(request.method, route, params);
    if (!category) return;
    const bound = who.get(request) ?? { caller: currentCaller(), tenant: currentTenant() };
    await trail
      .record({
        category,
        action: `${request.method} ${route}`,
        actor: bound.caller?.login ?? "(anonymous)",
        ...(bound.tenant ? { tenant: bound.tenant.id } : {}),
        target: request.url.split("?")[0]!,
        outcome: outcomeOf(reply.statusCode),
        address: request.ip,
        detail: detailOf(request, category, reply.statusCode),
      })
      .catch((error: unknown) => request.log.error({ err: error }, "Could not write the audit trail"));
  });
}

/** Sign-in audit events that are permission or admin changes rather than sign-ins. */
const SIGN_IN_CATEGORY: Partial<Record<SignInEvent, AuditCategory>> = {
  mfa_reset: "permission",
  api_client_changed: "permission",
  api_token_issued: "permission",
  webhook_changed: "admin",
  teams_linked: "permission",
};

/** Events too frequent and too low in value for the trail (each API call). */
const SKIPPED: ReadonlySet<SignInEvent> = new Set(["api_request"]);

/**
 * The sign-in audit, with every entry also written to the audit trail, so
 * sign-ins are covered by the same tamper evidence.
 */
export class ChainedSignInAudit implements SignInAudit {
  constructor(
    private readonly inner: SignInAudit,
    private readonly trail: AuditTrail,
  ) {}

  async record(entry: Omit<SignInAuditEntry, "at">): Promise<void> {
    await this.inner.record(entry);
    if (SKIPPED.has(entry.event)) return;
    const refused = /refused|failed/.test(entry.event);
    const tenant = currentTenant();
    await this.trail.record({
      category: SIGN_IN_CATEGORY[entry.event] ?? "sign_in",
      action: entry.event,
      actor: entry.login,
      ...(tenant ? { tenant: tenant.id } : {}),
      outcome: refused ? "refused" : "ok",
      ...(entry.address ? { address: entry.address } : {}),
      detail: { method: entry.method, ...(entry.detail ? { detail: entry.detail.slice(0, 300) } : {}) },
    });
  }

  list(options: { limit: number; before?: number; login?: string }): Promise<SignInAuditEntry[]> {
    return this.inner.list(options);
  }

  async ready(): Promise<void> {
    await Promise.all([this.inner.ready(), this.trail.ready()]);
  }
}
