import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { AppError } from "../src/core/errors.js";
import { runAs, type Caller, type TenantScope } from "../src/core/request-context.js";
import type { ItopResult } from "../src/itop/types.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { TenantResolver } from "../src/platform/tenancy/resolve.js";
import { TenantScopedClient } from "../src/platform/tenancy/scoped-client.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, testConfig } from "./helpers.js";

/**
 * Notification and approval rules are one list for the whole platform, so a
 * customer's administrators may manage them only while it has one customer.
 */
const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");
const schema = CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));

const ONE: Tenant = { id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10, 11] };
const SECOND: Tenant = { id: "globex", name: "Globex", status: "active", domains: ["globex.test"], orgIds: [20] };
const PLAIN: TenantScope = { id: "acme", name: "Acme", orgIds: [10, 11] };
const ONLY: TenantScope = { ...PLAIN, onlyCustomer: true };

function staff(login: string, orgId: number, isAdmin = true): Caller {
  return {
    userId: orgId * 10,
    login,
    contactId: orgId * 10 + 1,
    name: login,
    email: "",
    kind: "staff",
    profiles: [isAdmin ? "Administrator" : "Support Agent"],
    isAdmin,
    allowedOrgIds: [],
    orgId,
    credentials: { user: login, password: "pw" },
  };
}

/** Keeps what is created, so a rule can be made, listed, switched off and deleted. */
class RuleItop extends FakeItopClient {
  readonly rows: Array<{ class: string; id: number; fields: Record<string, unknown> }> = [];
  private lastId = 0;

  constructor() {
    super();
    const find = (p: Record<string, unknown>) => {
      const key = typeof p["key"] === "number" ? `SELECT ${String(p["class"])} WHERE id = ${p["key"]}` : String(p["key"]);
      const cls = /SELECT (\w+)/.exec(key)?.[1] ?? "";
      const id = /\bid = (\d+)/.exec(key)?.[1];
      return this.rows.filter((r) => (r.class === cls || (cls === "Trigger" && r.class.startsWith("Trigger"))) && (!id || r.id === Number(id)));
    };
    const answer = (rows: RuleItop["rows"]): ItopResult =>
      getResponse(rows.map((r) => ({ class: r.class, id: r.id, fields: { ...r.fields, id: String(r.id), finalclass: r.class } })));
    this.on("core/get", (p) => answer(find(p)));
    this.on("core/create", (p) => {
      const row = { class: String(p["class"]), id: ++this.lastId, fields: { ...(p["fields"] as Record<string, unknown>) } };
      this.rows.push(row);
      return answer([row]);
    });
    this.on("core/update", (p) => {
      const rows = find(p);
      for (const r of rows) Object.assign(r.fields, p["fields"]);
      return answer(rows);
    });
    this.on("core/delete", (p) => {
      const rows = find(p);
      for (const r of rows) this.rows.splice(this.rows.indexOf(r), 1);
      return answer(rows);
    });
  }
}

describe("who counts as the only customer", () => {
  const resolver = (tenants: Tenant[]) => new TenantResolver(new MemoryTenantStore(tenants), { enabled: true, platformLogins: ["root"] });
  const flag = async (tenants: Tenant[], user: Caller | null = staff("ann", 10), host = "app.example") =>
    (await resolver(tenants).resolve(host, user ?? undefined)).tenant?.onlyCustomer;

  it("is the one customer of the platform, for a signed-in user", async () => {
    assert.equal(await flag([ONE]), true);
    assert.equal(await flag([ONE], staff("ann", 10), "acme.test"), true);
    assert.equal(await flag([ONE], null, "acme.test"), undefined);
  });

  it("is nobody once there is a second one, disabled or not", async () => {
    assert.equal(await flag([ONE, SECOND]), undefined);
    assert.equal(await flag([ONE, { ...SECOND, status: "disabled" }]), undefined);
  });
});

describe("the guard for the only customer", () => {
  const setup = () => {
    const fake = new RuleItop();
    return { fake, client: new TenantScopedClient(fake.asClient(), schema) };
  };
  const admin = staff("ann", 10);
  const refused = (error: unknown) => error instanceof AppError && error.code === "forbidden";
  const create = (cls: string) => ({ class: cls, fields: { name: "x" }, output_fields: "id" });

  it("opens the notification and approval rules to its administrators", async () => {
    const { client } = setup();
    for (const cls of ["TriggerOnObjectCreate", "TriggerOnThresholdReached", "ActionEmail", "ActionNewsroom", "ApprovalRule"]) {
      await runAs(admin, () => client.call("core/create", create(cls)), ONLY);
      await runAs(admin, () => client.call("core/get", { class: cls, key: `SELECT ${cls}`, output_fields: "id" }), ONLY);
    }
  });

  it("links a trigger to an email or a bell message, not to another kind of action", async () => {
    const { client, fake } = setup();
    fake.rows.push({ class: "TriggerOnObjectCreate", id: 801, fields: {} }, { class: "ActionEmail", id: 802, fields: {} }, { class: "ActionWebhook", id: 803, fields: {} });
    const link = (action: number) =>
      runAs(admin, () => client.call("core/create", { class: "lnkTriggerAction", fields: { trigger_id: 801, action_id: action }, output_fields: "id" }), ONLY);
    await link(802);
    assert.deepEqual(fake.rows.at(-1)!.fields, { trigger_id: 801, action_id: 802 });
    await assert.rejects(link(803), /action_id/);
  });

  it("leaves the sent emails and the working hours read only", async () => {
    const { client } = setup();
    for (const cls of ["EventNotificationEmail", "CoverageWindow"]) {
      await runAs(admin, () => client.call("core/get", { class: cls, key: `SELECT ${cls}`, output_fields: "id" }), ONLY);
      await assert.rejects(runAs(admin, () => client.call("core/create", create(cls)), ONLY), refused);
      await assert.rejects(runAs(admin, () => client.call("core/update", { ...create(cls), key: 1 }), ONLY), refused);
      await assert.rejects(runAs(admin, () => client.call("core/delete", { class: cls, key: 1 }), ONLY), refused);
    }
  });

  it("opens nothing else, and still holds records to its organisations", async () => {
    const { client, fake } = setup();
    for (const cls of ["Action", "ActionWebhook", "ActionGoogleChatNotification", "lnkActionNotificationToContact", "SynchroDataSource", "NoSuchClass"]) {
      await assert.rejects(runAs(admin, () => client.call("core/get", { class: cls, key: `SELECT ${cls}`, output_fields: "id" }), ONLY), refused, cls);
    }
    await runAs(admin, () => client.call("core/get", { class: "UserRequest", key: "SELECT UserRequest", output_fields: "id" }), ONLY);
    assert.match(String(fake.calls.at(-1)!.params["key"]), /UserRequest\.org_id IN \(10,11\)/);
  });

  it("stays closed to other staff, and to anyone where there are more customers", async () => {
    const { client } = setup();
    const read = () => client.call("core/get", { class: "ActionEmail", key: "SELECT ActionEmail", output_fields: "id" });
    await assert.rejects(runAs(staff("sam", 10, false), read, ONLY), refused);
    await assert.rejects(runAs(undefined, read, ONLY), refused);
    await assert.rejects(runAs(admin, read, PLAIN), refused);
  });
});

describe("the Notifications and Approval rules screens for the only customer", async () => {
  const fake = new RuleItop();
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const tenants = new MemoryTenantStore([ONE]);
  const config = testConfig({
    navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
    dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
  });
  const { app } = buildApp(
    {
      ...config,
      tenancy: { enabled: true, platformLogins: ["root"] },
      notificationSender: { address: "support@acme.test", label: "Support" },
      appBaseUrl: "https://app.example",
    },
    { client: fake.asClient(), schema, sessions, resetTokens: undefined, tenants },
  );
  after(() => app.close());
  const ann = `intertec_sid=${await sessions.create(staff("ann", 10))}`;
  const sam = `intertec_sid=${await sessions.create(staff("sam", 10, false))}`;
  const send = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, cookie = ann, payload?: object) =>
    app.inject({ method, url, headers: { cookie, host: "app.example" }, ...(payload ? { payload } : {}) });
  const RULES = "/api/admin/notifications/rules";
  const list = async () => (await send("GET", RULES)).json().rules as Array<{ id: number; name: string }>;

  it("lets its administrator add, switch off and delete notification rules", async () => {
    const added = await send("POST", "/api/admin/baseline/notifications", ann, {});
    assert.equal(added.statusCode, 200, added.body);
    const rules = await list();
    assert.equal(rules.length, added.json().created.length);
    assert.ok(rules.length > 0);
    const off = await send("PATCH", `${RULES}/${rules[0]!.id}/status`, ann, { status: "off" });
    assert.equal(off.statusCode, 200, off.body);
    const gone = await send("DELETE", `${RULES}/${rules[0]!.id}`);
    assert.ok(gone.statusCode < 300, gone.body);
    assert.equal((await list()).length, rules.length - 1);
    assert.equal((await send("GET", "/api/admin/notifications/sent")).statusCode, 200);
  });

  it("lets them add an approval rule, set it on a request type and delete it", async () => {
    const url = "/api/admin/approvals/rules";
    fake.rows.push(
      { class: "CoverageWindow", id: 902, fields: { name: "Office hours" } },
      { class: "ServiceSubcategory", id: 905, fields: { name: "New laptop", service_name: "Hardware", status: "production" } },
    );
    const added = await send("POST", url, ann, {
      name: "Manager approves laptops",
      workingHoursId: 902,
      requestTypeIds: [905],
      levels: [{ approvers: [{ kind: "manager" }], decision: "first_answer", timeLimitHours: 0, onTimeout: "reject" }],
    });
    assert.ok(added.statusCode < 300, added.body);
    const [rule] = (await send("GET", url)).json().rules as Array<{ id: number; name: string; requestTypes: Array<{ id: number }> }>;
    assert.equal(rule?.name, "Manager approves laptops");
    assert.deepEqual(rule?.requestTypes.map((t) => t.id), [905]);
    const gone = await send("DELETE", `${url}/${rule!.id}`);
    assert.ok(gone.statusCode < 300, gone.body);
    assert.deepEqual((await send("GET", url)).json().rules, []);
  });

  it("keeps other staff out", async () => {
    for (const url of [RULES, "/api/admin/approvals/rules"]) assert.equal((await send("GET", url, sam)).statusCode, 403);
    assert.equal((await send("POST", "/api/admin/baseline/notifications", sam, {})).statusCode, 403);
  });

  // Last: it adds the second customer.
  it("closes by itself, for signed-in administrators too, when a second customer is added", async () => {
    const before = fake.rows.length;
    await tenants.save(SECOND);
    for (const url of [RULES, "/api/admin/notifications/sent", "/api/admin/approvals/rules"]) {
      assert.equal((await send("GET", url)).statusCode, 403, url);
    }
    assert.equal((await send("POST", "/api/admin/baseline/notifications", ann, {})).statusCode, 403);
    assert.equal(fake.rows.length, before);
  });
});
