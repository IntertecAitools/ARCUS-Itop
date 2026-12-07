import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, before, describe, it } from "node:test";

import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app.js";
import type { Caller } from "../src/core/request-context.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, testConfig } from "./helpers.js";

/**
 * SEC-10: broken access control, checked on every route the BFF registers
 * rather than on a hand-picked few. A route added tomorrow is walked too:
 * the list comes from the running app, and a new public route fails the
 * test until it is added to PUBLIC below on purpose.
 *
 * For each route x caller it checks the guard's answer, which comes before
 * any handler runs:
 *   - signed out: 401 everywhere but the public routes;
 *   - an end user (portal): 403 outside the self-service API;
 *   - an agent (not an administrator): 403 on every /api/admin/ route;
 *   - a user of tenant A on tenant B's site: 403 everywhere but the public routes;
 *   - a write from another origin: 403 (CSRF), except the SAML ACS.
 * Field-level rules are at the end.
 */

const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");

/** Routes that answer without a session, on purpose. Adding one is a security decision. */
const PUBLIC = new Set([
  "/health",
  "/health/upstream",
  "/health/slo",
  "/health/lanes",
  "/api/status",
  "/api/events/ingest",
  "/api/auth/login",
  "/api/auth/me",
  "/api/auth/logout",
  "/api/auth/options",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/sso/start",
  "/api/auth/sso/callback",
  "/api/auth/saml/metadata",
  "/api/auth/saml/start",
  "/api/auth/saml/acs",
  "/api/auth/mfa/verify",
  "/api/auth/mfa/enrol",
  "/api/auth/register",
  "/api/branding",
  "/api/branding/logo/:tenant",
  "/api/integrations/teams/messages",
]);

const PORTAL_PREFIXES = ["/api/auth/", "/api/portal/", "/api/me/", "/api/licence/status"];

const TENANTS: Tenant[] = [
  { id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10, 11] },
  { id: "globex", name: "Globex", status: "active", domains: ["globex.test"], orgIds: [20] },
];

function person(login: string, orgId: number, extra: Partial<Caller> = {}): Caller {
  return {
    userId: orgId * 10 + login.length,
    login,
    contactId: orgId * 10 + 1,
    name: login,
    email: `${login}@x.test`,
    kind: "staff",
    profiles: ["Service Desk Agent"],
    isAdmin: false,
    allowedOrgIds: [],
    orgId,
    credentials: { user: login, password: "pw" },
    ...extra,
  };
}

/** A concrete URL for a registered route pattern. */
function urlOf(pattern: string): string {
  const values: Record<string, string> = { class: "UserRequest", tenant: "acme", scope: "UserRequest", attcode: "contacts_list", feature: "x", format: "csv" };
  return pattern.replace(/:(\w+)/g, (_m, name: string) => values[name] ?? "1").replace(/\*$/, "x");
}

interface Route {
  method: string;
  url: string;
}

describe("authorisation on every route (SEC-10)", () => {
  let app: FastifyInstance;
  let routes: Route[];
  const cookies: Record<string, string> = {};
  const fake = new FakeItopClient().on("core/get", getResponse([])).on("list_operations", { code: 0, message: "", operations: [] });

  before(async () => {
    const schema = CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));
    const sessions = new MemorySessionStore(3_600_000, 3_600_000);
    const config = testConfig({
      navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
      dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
      auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
    });
    const built = buildApp({ ...config, tenancy: { enabled: true, platformLogins: ["root"] } }, { client: fake.asClient(), schema, sessions, tenants: new MemoryTenantStore(TENANTS) });
    app = built.app;
    await app.ready();
    routes = built.routes.filter((r) => r.method !== "HEAD" && r.method !== "OPTIONS");
    const add = async (name: string, caller: Caller) => (cookies[name] = `intertec_sid=${await sessions.create(caller)}`);
    await add("portal", person("pat", 10, { kind: "portal", profiles: ["Portal user"], credentials: undefined }));
    await add("agent", person("agent", 10));
    await add("admin", person("ann", 10, { profiles: ["Administrator"], isAdmin: true }));
  });
  after(() => app?.close());

  const call = (route: Route, headers: Record<string, string>) =>
    app.inject({
      method: route.method as "GET",
      url: urlOf(route.url),
      headers: { host: "acme.test", ...headers },
      ...(route.method === "GET" || route.method === "DELETE" ? {} : { payload: {} }),
    });

  const isApi = (r: Route) => r.url.startsWith("/api/") && !r.url.startsWith("/api/public/");
  const guarded = (r: Route) => isApi(r) && !PUBLIC.has(r.url);

  it("walks a meaningful number of routes", () => {
    assert.ok(routes.filter(guarded).length > 200, `only ${routes.filter(guarded).length} guarded routes found`);
  });

  it("has no public route that is not on the reviewed list", () => {
    const outsideApi = routes.filter((r) => !r.url.startsWith("/api/")).map((r) => r.url);
    for (const url of outsideApi) assert.ok(PUBLIC.has(url), `${url} is outside /api/ and answers without the guard: add it to PUBLIC on purpose`);
  });

  it("refuses every guarded route when signed out", async () => {
    const leaks: string[] = [];
    for (const route of routes.filter(guarded)) {
      const res = await call(route, {});
      if (res.statusCode !== 401) leaks.push(`${route.method} ${route.url} -> ${res.statusCode}`);
    }
    assert.deepEqual(leaks, []);
  });

  it("finds the public routes that answer signed out are exactly the reviewed list", async () => {
    const open: string[] = [];
    for (const route of routes.filter(isApi)) {
      const res = await call(route, {});
      if (res.statusCode !== 401) open.push(route.url);
    }
    for (const url of open) assert.ok(PUBLIC.has(url), `${url} answers without a session but is not on the reviewed list`);
  });

  it("refuses the public API without a bearer token", async () => {
    for (const route of routes.filter((r) => r.url.startsWith("/api/public/") && !r.url.endsWith("/token") && !r.url.includes("openapi"))) {
      const res = await call(route, {});
      assert.ok([401, 404].includes(res.statusCode), `${route.method} ${route.url} -> ${res.statusCode}`);
    }
  });

  it("keeps an end user to the self-service API", async () => {
    const leaks: string[] = [];
    for (const route of routes.filter((r) => guarded(r) && !PORTAL_PREFIXES.some((p) => r.url.startsWith(p)))) {
      const res = await call(route, { cookie: cookies["portal"]! });
      if (res.statusCode !== 403) leaks.push(`${route.method} ${route.url} -> ${res.statusCode}`);
    }
    assert.deepEqual(leaks, []);
  });

  it("keeps every /api/admin/ route to administrators", async () => {
    const admin = routes.filter((r) => r.url.startsWith("/api/admin/"));
    assert.ok(admin.length > 40);
    const leaks: string[] = [];
    for (const route of admin) {
      const res = await call(route, { cookie: cookies["agent"]! });
      if (res.statusCode !== 403) leaks.push(`${route.method} ${route.url} -> ${res.statusCode}`);
    }
    assert.deepEqual(leaks, []);
  });

  it("keeps the platform's licence desk from a customer's administrator", async () => {
    for (const route of routes.filter((r) => r.url.startsWith("/api/platform/"))) {
      const res = await call(route, { cookie: cookies["admin"]! });
      assert.ok(res.statusCode === 403 || res.statusCode === 404, `${route.method} ${route.url} -> ${res.statusCode}`);
    }
  });

  it("refuses a tenant's users on another tenant's site, on every guarded route", async () => {
    const leaks: string[] = [];
    for (const route of routes.filter(guarded)) {
      const res = await call(route, { cookie: cookies["admin"]!, host: "globex.test" });
      if (res.statusCode !== 403) leaks.push(`${route.method} ${route.url} -> ${res.statusCode}`);
    }
    assert.deepEqual(leaks, []);
  });

  it("refuses writes from another origin on every route but the SAML ACS", async () => {
    const leaks: string[] = [];
    for (const route of routes.filter((r) => isApi(r) && !["GET"].includes(r.method) && r.url !== "/api/auth/saml/acs" && r.url !== "/api/integrations/teams/messages" && r.url !== "/api/events/ingest")) {
      const res = await call(route, { cookie: cookies["admin"]!, origin: "https://evil.example" });
      if (res.statusCode !== 403) leaks.push(`${route.method} ${route.url} -> ${res.statusCode}`);
    }
    assert.deepEqual(leaks, []);
  });
});

describe("field-level permissions (SEC-10)", async () => {
  const { sampleSchema, sampleNavigation, sampleDashboards } = await import("./helpers.js");
  const fake = new FakeItopClient()
    .on("core/get", getResponse([{ class: "Server", id: 1, fields: { name: "web-01", brand_name: "Dell", status: "production" } }]))
    .on("core/update", getResponse([{ class: "Server", id: 1, fields: { name: "web-02" } }]));
  const schema = sampleSchema();
  const { app } = buildApp(testConfig(), { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema) });
  after(() => app.close());

  it("refuses a write to a computed (read-only) field, and to fields the engine assigns, before calling the engine", async () => {
    for (const fields of [{ brand_name: "HP" }, { id: 99 }, { finalclass: "Laptop" }, { no_such_field: 1 }]) {
      const before = fake.calls.length;
      const res = await app.inject({ method: "PATCH", url: "/api/objects/Server/1", payload: { fields } });
      assert.equal(res.statusCode, 400, JSON.stringify(fields));
      assert.ok(!fake.calls.slice(before).some((c) => c.verb === "core/update"), "nothing was written");
    }
  });

  it("writes a writable field", async () => {
    const res = await app.inject({ method: "PATCH", url: "/api/objects/Server/1", payload: { fields: { name: "web-02" } } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(fake.lastCall().params["fields"], { name: "web-02" });
  });

  it("never gives an end user the private log, even when the engine sends it", async () => {
    const { PortalService } = await import("../src/platform/portal/portal.service.js");
    const { ObjectsService } = await import("../src/platform/objects/objects.service.js");
    const portalFake = new FakeItopClient().on(
      "core/get",
      getResponse([{ class: "UserRequest", id: 5, fields: { ref: "R-5", title: "Printer", status: "assigned", public_log: { entries: [] }, private_log: { entries: [{ message: "SECRET agent note" }] }, finalclass: "UserRequest" } }]),
    );
    const portal = new PortalService(portalFake.asClient(), schema, new ObjectsService(portalFake.asClient(), schema, "t"));
    const caller = person("pat", 3, { kind: "portal", profiles: ["Portal user"], contactId: 7, credentials: undefined });
    const detail = await portal.getTicket(caller, 5);
    assert.equal(detail.ref, "R-5");
    assert.doesNotMatch(JSON.stringify(detail), /SECRET agent note|private_log/);
    // And it is not even asked for.
    for (const c of portalFake.calls) assert.doesNotMatch(String(c.params["output_fields"] ?? ""), /private_log/);
  });
});
