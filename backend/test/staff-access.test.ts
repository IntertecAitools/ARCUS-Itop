import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import type { Caller } from "../src/core/request-context.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { TenantResolver } from "../src/platform/tenancy/resolve.js";
import { MemoryStaffAccessStore, StaffAccessService } from "../src/platform/tenancy/staff-access.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, testConfig } from "./helpers.js";

const TENANTS: Tenant[] = [
  { id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10] },
  { id: "globex", name: "Globex", status: "active", domains: ["globex.test"], orgIds: [20] },
];

function staff(login: string, orgId: number): Caller {
  return {
    userId: orgId * 10 + login.length, login, contactId: 0, name: login, email: "", kind: "staff",
    profiles: ["Administrator"], isAdmin: true, allowedOrgIds: [], orgId,
    credentials: { user: login, password: "pw" },
  };
}

const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");

const silent = { info: () => {} };
const exists = async (id: string) => TENANTS.some((t) => t.id === id);

function service(mode: "open" | "jit" = "jit") {
  const clock = { now: new Date("2026-12-03T09:00:00Z") };
  const svc = new StaffAccessService({ mode, maxHours: 8 }, new MemoryStaffAccessStore(), () => clock.now);
  return { svc, clock };
}

describe("staff access grants (DPP-11)", () => {
  it("needs a reason and a duration within the limit, for a tenant that exists", async () => {
    const { svc } = service();
    await assert.rejects(svc.request({ tenantId: "acme", reason: "short", hours: 2 }, "root", exists, silent), /reason/);
    await assert.rejects(svc.request({ tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 9 }, "root", exists, silent), /1 to 8 hours/);
    await assert.rejects(svc.request({ tenantId: "nope", reason: "Ticket R-000123 escalation", hours: 2 }, "root", exists, silent), /no such customer/);
    const grant = await svc.request({ tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 2 }, "Root", exists, silent);
    assert.equal(grant.status, "pending");
    assert.equal(grant.login, "root");
  });

  it("is approved by someone else, is active until it expires, and logs each step", async () => {
    const { svc, clock } = service();
    const logged: Array<{ event: string }> = [];
    const log = { info: (o: unknown) => logged.push(o as { event: string }) };
    const grant = await svc.request({ tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 2 }, "root", exists, log);
    assert.equal(await svc.activeGrant("acme", "root"), undefined, "pending is not access");
    await assert.rejects(svc.decide(grant.id, true, "ROOT", log), /Someone else/);
    const approved = await svc.decide(grant.id, true, "ops2", log);
    assert.equal(approved.expiresAt, "2026-12-03T11:00:00.000Z");
    assert.equal((await svc.activeGrant("acme", "root"))?.id, grant.id);
    assert.equal(await svc.activeGrant("globex", "root"), undefined, "one tenant only");
    await assert.rejects(svc.decide(grant.id, false, "ops2", log), /already approved/);
    clock.now = new Date("2026-12-03T11:00:01Z");
    assert.equal(await svc.activeGrant("acme", "root"), undefined, "expired");
    assert.deepEqual(logged.map((l) => l.event), ["staff_access_requested", "staff_access_approved"]);
  });

  it("can be denied or revoked", async () => {
    const { svc } = service();
    const a = await svc.request({ tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 2 }, "root", exists, silent);
    assert.equal((await svc.decide(a.id, false, "ops2", silent)).status, "denied");
    assert.equal(await svc.activeGrant("acme", "root"), undefined);
    const b = await svc.request({ tenantId: "acme", reason: "Ticket R-000124 data fix", hours: 1 }, "root", exists, silent);
    await svc.decide(b.id, true, "ops2", silent);
    assert.ok(await svc.activeGrant("acme", "root"));
    assert.equal((await svc.revoke(b.id, "root", silent)).status, "revoked");
    assert.equal(await svc.activeGrant("acme", "root"), undefined);
  });
});

describe("tenant resolution with STAFF_ACCESS=jit", () => {
  it("keeps an operator out of a customer's site until a grant is active", async () => {
    const { svc } = service("jit");
    const resolver = new TenantResolver(new MemoryTenantStore(TENANTS), { enabled: true, platformLogins: ["root", "ops2"] }, svc);
    const without = await resolver.resolve("acme.test", staff("root", 1));
    assert.match(String(without.refused?.message), /approved, time-limited grant/);
    assert.equal((await resolver.resolve("app.example", staff("root", 1))).refused, undefined, "the platform address stays open");
    assert.equal((await resolver.resolve("acme.test", staff("ann", 10))).refused, undefined, "customers are unaffected");

    const grant = await svc.request({ tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 1 }, "root", exists, silent);
    await svc.decide(grant.id, true, "ops2", silent);
    const withGrant = await resolver.resolve("acme.test", staff("root", 1));
    assert.equal(withGrant.refused, undefined);
    assert.equal(withGrant.tenant?.id, "acme");
    assert.equal(withGrant.staffGrant, grant.id);
    assert.ok((await resolver.resolve("globex.test", staff("root", 1))).refused);
  });

  it("changes nothing with STAFF_ACCESS=open", async () => {
    const { svc } = service("open");
    const resolver = new TenantResolver(new MemoryTenantStore(TENANTS), { enabled: true, platformLogins: ["root"] }, svc);
    const res = await resolver.resolve("acme.test", staff("root", 1));
    assert.equal(res.refused, undefined);
    assert.equal(res.staffGrant, undefined);
  });
});

describe("staff access routes", async () => {
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const config = testConfig({
    navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
    dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
  });
  const { app } = buildApp(
    { ...config, tenancy: { enabled: true, platformLogins: ["root", "ops2"], staffAccess: { mode: "jit", maxHours: 8 } } },
    { client: new FakeItopClient().asClient(), sessions, resetTokens: undefined, tenants: new MemoryTenantStore(TENANTS), schema: CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json")) },
  );
  after(async () => app.close());
  const root = `intertec_sid=${await sessions.create(staff("root", 1))}`;
  const ops2 = `intertec_sid=${await sessions.create(staff("ops2", 1))}`;
  const ann = `intertec_sid=${await sessions.create(staff("ann", 10))}`;
  const call = (method: "GET" | "POST", url: string, cookie: string, host = "app.example", payload?: unknown) =>
    app.inject({ method, url, headers: { cookie, host }, ...(payload ? { payload } : {}) });

  it("lets operators request and approve on the platform address, and opens the customer's site", async () => {
    assert.equal((await call("GET", "/api/admin/ai-usage", root, "acme.test")).statusCode, 403);
    const asked = await call("POST", "/api/admin/staff-access", root, "app.example", { tenantId: "acme", reason: "Ticket R-000123 escalation", hours: 2 });
    assert.equal(asked.statusCode, 201);
    const id = asked.json().id as string;
    assert.equal((await call("POST", `/api/admin/staff-access/${id}/approve`, root)).statusCode, 403);
    assert.equal((await call("POST", `/api/admin/staff-access/${id}/approve`, ops2)).statusCode, 200);
    assert.equal((await call("GET", "/api/admin/ai-usage", root, "acme.test")).statusCode, 200);
    const list = (await call("GET", "/api/admin/staff-access", ops2)).json();
    assert.equal(list.mode, "jit");
    assert.equal(list.grants[0].decidedBy, "ops2");
    assert.equal((await call("POST", `/api/admin/staff-access/${id}/revoke`, ops2)).statusCode, 200);
    assert.equal((await call("GET", "/api/admin/ai-usage", root, "acme.test")).statusCode, 403);
  });

  it("gives an operator on the platform address only the platform's routes, never customer data unscoped", async () => {
    assert.equal((await call("GET", "/api/objects/UserRequest", root)).statusCode, 403);
    assert.equal((await call("GET", "/api/admin/ai-usage", root)).statusCode, 403);
    assert.equal((await call("GET", "/api/admin/staff-access", root)).statusCode, 200);
    assert.equal((await call("GET", "/api/admin/tenants", root)).statusCode, 200);
    // Retention is the platform's own job; people's data still needs a grant.
    assert.notEqual((await call("GET", "/api/admin/retention", root)).statusCode, 403);
    assert.equal((await call("GET", "/api/admin/data-subjects?email=ann%40acme.test", root)).statusCode, 403);
  });

  it("is closed to customers' administrators", async () => {
    assert.equal((await call("GET", "/api/admin/staff-access", ann)).statusCode, 403);
  });
});
