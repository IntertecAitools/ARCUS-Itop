import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { currentCaller, serviceAccountBound, type Caller } from "../src/core/request-context.js";
import type { ItopResult } from "../src/itop/types.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, testConfig } from "./helpers.js";

/**
 * FUN-15: two entities (group companies, departments) inside ONE tenant.
 * Acme owns organisations 10 (Acme HQ) and 11 (Acme Labs). Each entity's
 * users have their account limited to their own organisation (the engine's
 * "allowed organisations"). The engine enforces that per account; what these
 * tests prove is that the BFF never gets round it: every read runs as the
 * signed-in user (never the service account), nothing one user fetched is
 * served to another from a cache, and lists, records, searches, exports,
 * lookups and the AI's evidence all come back limited to the entity.
 */

const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");
const schema = CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));
const TENANTS: Tenant[] = [{ id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10, 11] }];

interface Row {
  class: string;
  id: number;
  org: number;
  fields: Record<string, unknown>;
}

const DATA: Row[] = [
  { class: "Organization", id: 10, org: 10, fields: { name: "Acme HQ" } },
  { class: "Organization", id: 11, org: 11, fields: { name: "Acme Labs" } },
  { class: "UserRequest", id: 100, org: 10, fields: { ref: "R-100", title: "HQ payroll access" } },
  { class: "UserRequest", id: 101, org: 11, fields: { ref: "R-101", title: "Labs prototype leak" } },
  { class: "Problem", id: 35, org: 11, fields: { ref: "P-000035", title: "Labs build farm down", description: "Labs only" } },
];

const USERS: Record<string, number[]> = { hq: [10], labs: [11] };

function caller(login: string): Caller {
  const orgId = USERS[login]![0]!;
  return {
    userId: orgId,
    login,
    contactId: orgId + 1000,
    name: login,
    email: "",
    kind: "staff",
    profiles: ["Service Desk Agent", "Problem Manager"],
    isAdmin: false,
    allowedOrgIds: USERS[login]!,
    orgId,
    credentials: { user: login, password: "pw" },
  };
}

/** The engine: each account sees only its allowed organisations' records. */
class SiloedEngine extends FakeItopClient {
  readonly exports: Array<{ as: string; expression: string }> = [];

  constructor() {
    super();
    this.on("core/get", (p) => {
      const as = this.calls.at(-1)!.as;
      const allowed = USERS[as];
      const key = typeof p["key"] === "number" ? `SELECT ${String(p["class"])} WHERE id = ${p["key"]}` : String(p["key"]);
      const cls = /SELECT (\w+)/.exec(key)?.[1] ?? String(p["class"]);
      let rows = DATA.filter((r) => r.class === cls || (cls === "Ticket" && r.class === "UserRequest"));
      const id = /WHERE id = (\d+)/.exec(key)?.[1];
      if (id) rows = rows.filter((r) => r.id === Number(id));
      const like = /LIKE '%([^%']+)%'/.exec(key)?.[1];
      if (like) rows = rows.filter((r) => JSON.stringify(r.fields).toLowerCase().includes(like.toLowerCase()));
      if (allowed) rows = rows.filter((r) => allowed.includes(r.org));
      return getResponse(rows.map((r) => ({ class: r.class, id: r.id, fields: { id: String(r.id), org_id: String(r.org), friendlyname: String(r.fields["name"] ?? r.fields["ref"]), ...r.fields } })));
    });
    this.on("core/get_related", { code: 0, message: "", objects: {}, relations: {} } as ItopResult);
  }

  async postScript(_script: string, params: Record<string, string>, options: { asService?: boolean } = {}): Promise<Response> {
    const as = options.asService || serviceAccountBound() ? "service" : (currentCaller()?.credentials?.user ?? "?");
    this.exports.push({ as, expression: params["expression"] ?? "" });
    return new Response("id\n", { headers: { "content-type": "text/csv", "content-disposition": "attachment; filename=x.csv" } });
  }
}

describe("entity separation inside one tenant (FUN-15)", async () => {
  const fake = new SiloedEngine();
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const config = testConfig({
    navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
    dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
    // Lookups are cached: one entity's answer must never be served to the other.
    lookupCacheTtlMs: 60_000,
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
  });
  const { app } = buildApp({ ...config, tenancy: { enabled: true, platformLogins: [] } }, { client: fake.asClient(), schema, sessions, tenants: new MemoryTenantStore(TENANTS) });
  after(() => app.close());
  const hq = `intertec_sid=${await sessions.create(caller("hq"))}`;
  const labs = `intertec_sid=${await sessions.create(caller("labs"))}`;
  const get = (url: string, cookie: string) => app.inject({ method: "GET", url, headers: { cookie, host: "acme.test" } });
  const ids = (body: { items: Array<{ id: number }> }) => body.items.map((i) => Number(i.id)).sort();

  it("lists only the user's own entity's tickets", async () => {
    assert.deepEqual(ids((await get("/api/objects/UserRequest", hq)).json()), [100]);
    assert.deepEqual(ids((await get("/api/objects/UserRequest", labs)).json()), [101]);
  });

  it("cannot open the other entity's ticket by its id", async () => {
    assert.equal((await get("/api/objects/UserRequest/101", hq)).statusCode, 404);
    assert.equal((await get("/api/objects/UserRequest/100", labs)).statusCode, 404);
  });

  it("cannot find it by searching for its words", async () => {
    const res = await get(`/api/objects/UserRequest?q=${encodeURIComponent("prototype")}`, hq);
    assert.doesNotMatch(res.body, /Labs prototype leak/);
  });

  it("does not get the other entity's organisations from the lookup cache", async () => {
    const first = await get("/api/lookups/Organization", labs);
    assert.match(first.body, /Acme Labs/);
    const second = await get("/api/lookups/Organization", hq);
    assert.doesNotMatch(second.body, /Acme Labs/, "HQ was served Labs' cached answer");
    assert.match(second.body, /Acme HQ/);
  });

  it("exports as the user, so the engine limits the file to the entity", async () => {
    await get("/api/objects/UserRequest/export?format=csv", hq);
    const last = fake.exports.at(-1);
    assert.ok(last, "an export ran");
    assert.equal(last.as, "hq");
  });

  it("cannot aim the AI's evidence at the other entity's problem", async () => {
    const res = await get("/api/problems/35/rca-evidence", hq);
    assert.equal(res.statusCode, 404);
    assert.doesNotMatch(res.body, /Labs build farm/);
    assert.equal((await get("/api/problems/35/rca-evidence", labs)).statusCode, 200);
  });

  it("makes every staff read as the signed-in user, never the service account", () => {
    const staffReads = fake.calls.filter((c) => c.verb === "core/get" && c.as !== "service");
    assert.ok(staffReads.length > 5);
    const serviceReads = fake.calls.filter((c) => c.verb === "core/get" && c.as === "service" && /UserRequest|Problem/.test(JSON.stringify(c.params)));
    assert.deepEqual(serviceReads, [], "a ticket or problem was read with the service account, outside the entity limits");
  });
});
