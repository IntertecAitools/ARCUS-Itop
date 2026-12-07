import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { AppError, badRequest, notFound } from "../../core/errors.js";
import { RateLimiter } from "../../core/rate-limiter.js";
import { enterServiceContext, type Caller, type TenantScope } from "../../core/request-context.js";
import { intParam, parse } from "../../core/validate.js";
import type { ObjectDto } from "../objects/objects.service.js";
import { scopeOf } from "../tenancy/resolve.js";
import type { Services } from "../../services.js";
import type { ApiClient } from "./clients.js";
import { ipAllowed } from "./network.js";
import { buildOpenApi } from "./openapi.js";
import { EVENT_TYPES, RESOURCES, isScope, type PublicResource, type Scope } from "./resources.js";
import { registerWebhookRoutes } from "./webhook.routes.js";

declare module "fastify" {
  interface FastifyContextConfig {
    /** The scope a public API route needs (platform/integrations). */
    scope?: Scope;
  }
}

export const PUBLIC_PREFIX = "/api/public/";
export const V1 = "/api/public/v1";
export const TOKEN_PATH = "/api/public/oauth/token";
export const SPEC_PATH = `${V1}/openapi.json`;

/** An authenticated public API request: the client and what its token grants. */
export interface ApiGrant {
  client: ApiClient;
  scopes: Scope[];
}

const grants = new WeakMap<FastifyRequest, ApiGrant>();

export function grantOf(request: FastifyRequest): ApiGrant {
  const grant = grants.get(request);
  if (!grant) throw new AppError("unauthorized", "An access token is required.");
  return grant;
}

/** The caller an API client acts as: no iTop account, no person. */
function apiCaller(client: ApiClient): Caller {
  return {
    userId: 0,
    login: `api:${client.id}`,
    contactId: 0,
    name: client.name,
    email: "",
    kind: "staff",
    profiles: [],
    isAdmin: false,
    allowedOrgIds: [],
    orgId: 0,
  };
}

/** The tenant a client acts for: its scope, undefined without tenancy; throws when it is gone or suspended. */
async function tenantScopeOf(services: Services, client: ApiClient): Promise<TenantScope | undefined> {
  if (!services.tenancy.enabled) return undefined;
  const tenant = (await services.tenantStore.list()).find((t) => t.id === client.tenantId);
  if (!tenant || tenant.status !== "active") throw new AppError("forbidden", "This client's organisation cannot use the API.");
  return scopeOf(tenant);
}

/**
 * The guard in front of /api/public/v1: a bearer token from the token
 * endpoint, the client's IP allow-list and rate limit, the route's scope.
 * It binds the client as the caller and its tenant as the scope, so the
 * tenant guard holds every iTop call to the client's own records.
 *
 * Registered right after the sign-in guard, so the licence guard after it
 * sees the client (a licence in read-only mode refuses API writes too).
 */
export function registerPublicApiGuard(app: FastifyInstance, services: Services): void {
  const integrations = services.integrations!;
  const limiters = new Map<string, { limit: number; limiter: RateLimiter }>();

  const limiterFor = (client: ApiClient): RateLimiter => {
    const hit = limiters.get(client.id);
    if (hit && hit.limit === client.rateLimitPerMinute) return hit.limiter;
    const limiter = new RateLimiter(client.rateLimitPerMinute, 60_000, integrations.now, "api-client");
    limiters.set(client.id, { limit: client.rateLimitPerMinute, limiter });
    return limiter;
  };

  const refuse = (reply: FastifyReply, message: string, error = "invalid_token"): AppError => {
    reply.header("WWW-Authenticate", `Bearer realm="api", error="${error}"`);
    return new AppError("unauthorized", message);
  };

  async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<{ caller: Caller; tenant?: TenantScope }> {
    const header = request.headers.authorization ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
      reply.header("WWW-Authenticate", 'Bearer realm="api"');
      throw new AppError("unauthorized", `Send an access token from ${TOKEN_PATH} as "Authorization: Bearer <token>".`);
    }
    const claims = integrations.tokens.verify(match[1]!);
    if (!claims) throw refuse(reply, "The access token is invalid or expired.");
    const client = await integrations.clients.forToken(claims.c, claims.v);
    if (!client || client.tenantId !== claims.t) throw refuse(reply, "The access token was revoked.");
    if (!ipAllowed(request.ip, client.ipAllowList)) {
      throw new AppError("forbidden", "This client may not be used from this address.");
    }
    const limiter = limiterFor(client);
    if (!(await limiter.allow(client.id))) {
      const retryAfterSeconds = Math.max(1, Math.ceil((await limiter.retryAfterMs(client.id)) / 1000));
      reply.header("RateLimit-Limit", String(client.rateLimitPerMinute));
      reply.header("RateLimit-Remaining", "0");
      throw new AppError("rate_limited", "Too many requests for this client. Slow down.", { details: { retryAfterSeconds } });
    }
    reply.header("RateLimit-Limit", String(client.rateLimitPerMinute));
    reply.header("RateLimit-Remaining", String(await limiter.remaining(client.id)));
    const required = request.routeOptions.config.scope;
    const scopes = claims.s.filter((s) => isScope(s) && client.scopes.includes(s));
    if (required && !scopes.includes(required)) {
      reply.header("WWW-Authenticate", `Bearer realm="api", error="insufficient_scope", scope="${required}"`);
      throw new AppError("forbidden", `This needs the "${required}" scope.`);
    }
    grants.set(request, { client, scopes });
    return { caller: apiCaller(client), ...(await tenantScopeOf(services, client).then((t) => (t ? { tenant: t } : {}))) };
  }

  app.addHook("onRequest", (request, reply, done) => {
    const path = request.routeOptions.url;
    if (!path?.startsWith(`${V1}/`) || path === SPEC_PATH) return done();
    // Callback style, like the sign-in guard: the context bound here must
    // reach the handler (see registerAuth).
    authenticate(request, reply).then(
      ({ caller, tenant }) => {
        enterServiceContext(caller, tenant);
        done();
      },
      (error: Error) => done(error),
    );
  });

  // Every write an integration makes lands in the audit log.
  app.addHook("onResponse", async (request, reply) => {
    const grant = grants.get(request);
    if (!grant || request.method === "GET" || request.method === "HEAD") return;
    await services.signInAudit
      .record({
        event: "api_request",
        login: `api:${grant.client.id}`,
        method: "api",
        address: request.ip,
        detail: `${grant.client.name}: ${request.method} ${request.url.split("?")[0]} -> ${reply.statusCode}`,
      })
      .catch((error: unknown) => request.log.error({ err: error }, "Could not write the audit log"));
  });
}

// ── The token endpoint (OAuth 2.0 client credentials, RFC 6749 section 4.4) ─

interface OAuthError {
  status: number;
  error: string;
  description: string;
}

function oauthError(reply: FastifyReply, e: OAuthError) {
  if (e.status === 401) reply.header("WWW-Authenticate", 'Basic realm="api"');
  return reply.code(e.status).header("Cache-Control", "no-store").send({ error: e.error, error_description: e.description });
}

/** client_id and client_secret from HTTP Basic (preferred) or the form body. */
function clientCredentials(request: FastifyRequest, body: Record<string, string>): { id: string; secret: string } | undefined {
  const basic = /^Basic\s+(\S+)$/i.exec(request.headers.authorization ?? "");
  if (basic) {
    const decoded = Buffer.from(basic[1]!, "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    if (colon < 0) return undefined;
    try {
      return { id: decodeURIComponent(decoded.slice(0, colon)), secret: decodeURIComponent(decoded.slice(colon + 1)) };
    } catch {
      return undefined;
    }
  }
  if (body["client_id"] && body["client_secret"]) return { id: body["client_id"], secret: body["client_secret"] };
  return undefined;
}

function registerTokenEndpoint(app: FastifyInstance, services: Services): void {
  const integrations = services.integrations!;
  // Failed client authentications per address: a hard cap on guessing.
  const failures = new RateLimiter(20, 5 * 60_000, integrations.now, "api-token-failures");

  app.register(async (scope) => {
    // RFC 6749 requires form encoding; JSON is accepted too. Only this route.
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 8_192 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });

    scope.post(TOKEN_PATH, async (request, reply) => {
      const raw = (request.body ?? {}) as Record<string, unknown>;
      const body = Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string")) as Record<string, string>;
      if (await failures.blocked(request.ip)) {
        const retry = Math.max(1, Math.ceil((await failures.retryAfterMs(request.ip)) / 1000));
        reply.header("Retry-After", String(retry));
        return oauthError(reply, { status: 429, error: "slow_down", description: "Too many failed attempts. Try again later." });
      }
      if (body["grant_type"] !== "client_credentials") {
        return oauthError(reply, { status: 400, error: "unsupported_grant_type", description: "Only grant_type=client_credentials is supported." });
      }
      const credentials = clientCredentials(request, body);
      const grant = credentials ? await integrations.clients.authenticate(credentials.id, credentials.secret) : undefined;
      if (!grant) {
        await failures.record(request.ip);
        await services.signInAudit.record({
          event: "api_token_refused",
          login: credentials?.id.slice(0, 64) ?? "(none)",
          method: "api",
          address: request.ip,
          detail: "Wrong client credentials, or the client is disabled.",
        });
        return oauthError(reply, { status: 401, error: "invalid_client", description: "Client authentication failed." });
      }
      const { client } = grant;
      if (!ipAllowed(request.ip, client.ipAllowList)) {
        await services.signInAudit.record({
          event: "api_token_refused",
          login: `api:${client.id}`,
          method: "api",
          address: request.ip,
          detail: "Address outside the client's allow-list.",
        });
        return oauthError(reply, { status: 403, error: "access_denied", description: "This client may not be used from this address." });
      }
      try {
        await tenantScopeOf(services, client);
      } catch {
        return oauthError(reply, { status: 403, error: "access_denied", description: "This client's organisation cannot use the API." });
      }
      const requested = (body["scope"] ?? "").split(" ").filter(Boolean);
      const unknown = requested.filter((s) => !client.scopes.includes(s as Scope));
      if (unknown.length > 0) {
        return oauthError(reply, { status: 400, error: "invalid_scope", description: `Not granted to this client: ${unknown.join(" ")}.` });
      }
      const scopes = (requested.length > 0 ? requested : client.scopes) as Scope[];
      const { token, expiresIn } = integrations.tokens.issue(
        { c: client.id, t: client.tenantId, s: scopes, v: grant.tokenVersion },
        integrations.config.tokenTtlSeconds,
      );
      await services.signInAudit.record({
        event: "api_token_issued",
        login: `api:${client.id}`,
        method: "api",
        address: request.ip,
        detail: `${client.name}: ${scopes.join(" ")}`,
      });
      return reply
        .header("Cache-Control", "no-store")
        .header("Pragma", "no-cache")
        .send({ access_token: token, token_type: "Bearer", expires_in: expiresIn, scope: scopes.join(" ") });
    });
  });
}

// ── v1 resources ───────────────────────────────────────────────────────────

function toPublic(object: ObjectDto) {
  return { id: object.id, type: object.class, label: object.label, fields: object.fields };
}

const listQuery = z
  .object({
    page: intParam(1, 100_000, 1),
    limit: intParam(1, 200, 50),
    q: z.string().max(200).optional(),
    fields: z.string().max(2_000).optional(),
    sort: z.string().max(64).regex(/^[a-z_][a-z0-9_]*$/i).optional(),
    order: z.enum(["asc", "desc"]).optional(),
  })
  .passthrough();

const idParam = z.object({ id: z.coerce.number().int().positive() });
const writeBody = z.object({ fields: z.record(z.unknown()) });
const createBody = writeBody.extend({ type: z.string().max(64).optional() });
const actionParams = idParam.extend({ action: z.string().regex(/^[a-z_][a-z0-9_]*$/i).max(64) });
const actionBody = z.object({ fields: z.record(z.unknown()).optional(), comment: z.string().max(2_000).optional() }).optional();

function commentFor(request: FastifyRequest): string {
  return `via API client "${grantOf(request).client.name}"`;
}

function registerResource(app: FastifyInstance, services: Services, resource: PublicResource): void {
  const { objects, schema } = services;
  const base = `${V1}/${resource.path}`;
  const info = schema.get(resource.className);
  if (!info) return; // A record type this installation does not have (a module not installed).
  const summary = resource.summaryFields.filter((f) => info.fields[f]).join(",");

  /** The record, if it is one of this resource's type (and in the tenant: the scoped client sees to that). */
  const load = async (id: number, fields?: string) => {
    const object = await objects.get(resource.className, id, fields);
    return object;
  };

  app.get(base, { config: { scope: resource.readScope } }, async (request) => {
    const query = parse(listQuery, request.query, "query");
    const known = new Set(["page", "limit", "q", "fields", "sort", "order", ...resource.filters]);
    const extra = Object.keys(query).filter((k) => !known.has(k));
    if (extra.length > 0) throw badRequest(`Unknown query parameter: ${extra.join(", ")}. Filters here: ${resource.filters.join(", ")}.`);
    const filters: Record<string, string> = {};
    for (const name of resource.filters) {
      const value = (query as Record<string, unknown>)[name];
      if (typeof value === "string" && value !== "") filters[name] = value;
    }
    const result = await objects.list(resource.className, {
      page: query.page,
      limit: query.limit,
      ...(query.q ? { q: query.q } : {}),
      ...(Object.keys(filters).length > 0 ? { filters } : {}),
      fields: query.fields ?? summary,
      ...(query.sort ? { sort: query.sort, order: query.order ?? "asc" } : {}),
    });
    return {
      data: result.items.map(toPublic),
      page: result.page,
      limit: result.limit,
      total: result.total,
      hasMore: result.hasMore,
    };
  });

  app.get(`${base}/:id`, { config: { scope: resource.readScope } }, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const { fields } = parse(z.object({ fields: z.string().max(2_000).optional() }), request.query, "query");
    return { data: toPublic(await load(id, fields)) };
  });

  if (!resource.writeScope) return;
  const writeScope = resource.writeScope;

  app.post(base, { config: { scope: writeScope } }, async (request, reply) => {
    const body = parse(createBody, request.body, "request body");
    let cls = resource.className;
    if (resource.createClasses) {
      if (!body.type || !resource.createClasses.includes(body.type)) {
        throw badRequest(`Say which type of ${resource.noun} to create: "type" is one of ${resource.createClasses.join(", ")}.`);
      }
      cls = body.type;
    } else if (body.type !== undefined && body.type !== resource.className) {
      throw badRequest(`"type" must be ${resource.className} here, or left out.`);
    }
    const { object } = await objects.create(cls, body.fields, { comment: commentFor(request) });
    reply.code(201).header("Location", `${base}/${object.id}`);
    return { data: toPublic(object) };
  });

  app.patch(`${base}/:id`, { config: { scope: writeScope } }, async (request) => {
    const { id } = parse(idParam, request.params, "path");
    const body = parse(writeBody, request.body, "request body");
    const current = await load(id, "id");
    const { object } = await objects.update(current.class, id, body.fields, { comment: commentFor(request) });
    return { data: toPublic(object) };
  });

  // Lifecycle actions (resolve, close, assign...) on records that have a lifecycle.
  if (info.lifecycle || schema.descendants(resource.className).some((c) => c.lifecycle)) {
    app.post(`${base}/:id/actions/:action`, { config: { scope: writeScope } }, async (request) => {
      const { id, action } = parse(actionParams, request.params, "path");
      const body = parse(actionBody, request.body ?? undefined, "request body");
      const current = await load(id, "id");
      const object = await objects.applyStimulus(current.class, id, action, body?.fields, {
        comment: body?.comment?.trim() ? `${body.comment.trim()} (${commentFor(request)})` : commentFor(request),
      });
      return { data: toPublic(object) };
    });
  }
}

/** The token endpoint, the spec, and every v1 route. Only with PUBLIC_API=on. */
export function registerPublicApi(app: FastifyInstance, services: Services): void {
  registerTokenEndpoint(app, services);

  const spec = buildOpenApi(services.schema, services.config.publicName ?? "Servicedesk");
  app.get(SPEC_PATH, async (_request, reply) => {
    reply.header("Cache-Control", "public, max-age=300");
    return spec;
  });

  for (const resource of RESOURCES) registerResource(app, services, resource);

  app.get(`${V1}/events`, async () => ({ data: EVENT_TYPES }));

  registerWebhookRoutes(app, services, {
    base: `${V1}/webhooks`,
    scope: "webhooks:manage",
    tenantOf: (request) => grantOf(request).client.tenantId,
    by: (request) => `api:${grantOf(request).client.id}`,
  });

  // Anything else under v1 is a 404 in the API's own shape, after the guard.
  app.all(`${V1}/*`, async () => {
    throw notFound("No such endpoint in API v1.");
  });
}
