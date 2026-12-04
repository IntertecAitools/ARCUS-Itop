import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Mail, Mailer } from "../src/platform/auth/mailer.js";
import { EvaluationsService } from "../src/platform/evaluations/evaluations.service.js";
import { FeatureFlags } from "../src/platform/feature-flags/feature-flags.js";
import { addMonths, dueReminder, invoiceSchedule, termEnd } from "../src/platform/orders/orders.js";
import { OrdersService, type LicenceIssuer } from "../src/platform/orders/orders.service.js";
import { MemoryTenantStore } from "../src/platform/tenancy/tenant.store.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { getResponse } from "./helpers.js";
import { defaultFake, productTenants, tenantApp } from "./product-helpers.js";

class FakeMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
  }
}

function fakeIssuer(fail = false) {
  const issued: Parameters<LicenceIssuer["issue"]>[0][] = [];
  const issuer: LicenceIssuer = {
    async issue(i) {
      if (fail) throw new Error("signer offline");
      issued.push(i);
      return { licenceId: `ARC-2026-00000${issued.length}`, expiresAt: null };
    },
  };
  return { issuer, issued };
}

function itopWithOrgs() {
  const fake = defaultFake();
  let next = 500;
  const created: { class: string; fields: Record<string, unknown> }[] = [];
  fake.on("core/create", (p) => {
    created.push({ class: String(p["class"]), fields: p["fields"] as Record<string, unknown> });
    return getResponse([{ class: String(p["class"]), id: ++next, fields: { id: String(next) } }]);
  });
  return { fake, created };
}

describe("orders (SAS-03): schedule and reminders", () => {
  it("ends a term the day before its anniversary", () => {
    assert.equal(termEnd("2026-12-01", 1), "2027-11-30");
    assert.equal(termEnd("2027-01-31", 3), "2030-01-30");
    assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  });

  it("splits the total into invoices that add up, remainder on the first", () => {
    const q = invoiceSchedule("2026-12-01", 1, "quarterly", 100_001);
    assert.deepEqual(q.map((l) => l.due), ["2026-12-01", "2027-03-01", "2027-06-01", "2027-09-01"]);
    assert.equal(q.reduce((s, l) => s + l.amountMinor, 0), 100_001);
    assert.equal(q[0]!.amountMinor, 25_001);
    assert.equal(q[3]!.periodEnd, "2027-11-30");
    assert.equal(q[0]!.periodEnd, "2027-02-28");
    assert.equal(invoiceSchedule("2026-12-01", 3, "annual", 900).length, 3);
    assert.equal(invoiceSchedule("2026-12-01", 1, "monthly", 1200).length, 12);
    assert.deepEqual(invoiceSchedule("2026-12-01", 5, "upfront", 5).map((l) => [l.amountMinor, l.periodEnd]), [[5, "2031-11-30"]]);
  });

  it("reminds at 90, 60 and 30 days, once each, never late for a passed one", () => {
    const o = { endDate: "2027-11-30", status: "active" as const, reminders: [] as { days: number; sentAt: string; to: string[] }[] };
    assert.equal(dueReminder(o, "2027-08-01"), undefined);
    assert.equal(dueReminder(o, "2027-09-01"), 90);
    assert.equal(dueReminder({ ...o, reminders: [{ days: 90, sentAt: "", to: [] }] }, "2027-09-02"), undefined);
    assert.equal(dueReminder({ ...o, reminders: [{ days: 90, sentAt: "", to: [] }] }, "2027-10-01"), 60);
    // Server down at 90 and 60: only the 30-day one goes.
    assert.equal(dueReminder(o, "2027-11-15"), 30);
    assert.equal(dueReminder({ ...o, reminders: [{ days: 30, sentAt: "", to: [] }] }, "2027-11-20"), undefined);
    assert.equal(dueReminder(o, "2027-12-01"), undefined);
    assert.equal(dueReminder({ ...o, status: "renewed" }, "2027-11-15"), undefined);
  });
});

describe("orders (SAS-03): an order becomes a customer", () => {
  function setup(opts: { fail?: boolean; withIssuer?: boolean; today?: string } = {}) {
    const docs = new MemoryDocStore();
    const tenants = new MemoryTenantStore(productTenants());
    const { fake, created } = itopWithOrgs();
    const { issuer, issued } = fakeIssuer(opts.fail);
    const mailer = new FakeMailer();
    let today = new Date(`${opts.today ?? "2026-12-04"}T09:00:00Z`);
    const service = new OrdersService({
      store: docs,
      tenants,
      client: fake.asClient(),
      flags: new FeatureFlags(docs),
      tenancy: true,
      ...(opts.withIssuer === false ? {} : { issuer }),
      mailer,
      notifyEmail: "billing@intertec.test",
      productName: "Arcus",
      now: () => today,
    });
    return { service, tenants, created, issued, mailer, setToday: (d: string) => (today = new Date(`${d}T09:00:00Z`)) };
  }
  const input = {
    customer: "Initech",
    orderRef: "PO-77",
    tenant: { id: "initech", domains: ["initech.example"] },
    edition: "PRO",
    agents: 25,
    termYears: 1,
    startDate: "2026-12-15",
    currency: "AED",
    totalMinor: 3_000_000,
    billing: "quarterly" as const,
    billingEmail: "ap@initech.example",
  };

  it("creates the organisation, the tenant, the licence and the schedule", async () => {
    const { service, tenants, created, issued } = setup();
    const order = await service.create(input);
    assert.match(order.id, /^ORD-2026-0001$/);
    assert.equal(created[0]!.class, "Organization");
    const tenant = (await tenants.list()).find((t) => t.id === "initech")!;
    assert.deepEqual(tenant.orgIds, [501]);
    assert.equal(issued[0]!.tenantId, "initech");
    assert.equal(issued[0]!.type, "subscription");
    assert.equal(order.licenceId, "ARC-2026-000001");
    assert.equal(order.endDate, "2027-12-14");
    assert.equal(order.invoices.length, 4);
    await assert.rejects(service.create(input), /already exists/);
  });

  it("is all or nothing when the licence cannot be issued", async () => {
    const { service, tenants } = setup({ fail: true });
    await assert.rejects(service.create(input), /licence could not be issued/);
    assert.ok(!(await tenants.list()).some((t) => t.id === "initech"));
  });

  it("without a signer records that the licence is still to be issued", async () => {
    const { service } = setup({ withIssuer: false });
    const order = await service.create({ ...input, tenant: { ...input.tenant, orgIds: [77] } });
    assert.equal(order.licenceId, undefined);
    assert.match(order.licencePending!, /licence desk/);
  });

  it("sends the reminders when due, to the customer and the billing desk, once", async () => {
    const { service, mailer, setToday } = setup();
    await service.create(input);
    setToday("2027-09-20");
    const dry = await service.runReminders(true);
    assert.equal(dry.sent[0]!.days, 90);
    assert.equal(mailer.sent.length, 0);
    const real = await service.runReminders(false);
    assert.deepEqual(real.sent[0]!.to, ["ap@initech.example", "billing@intertec.test"]);
    assert.equal(mailer.sent.length, 2);
    assert.match(mailer.sent[0]!.subject, /ends on 2027-12-14/);
    assert.equal((await service.runReminders(false)).sent.length, 0);
    setToday("2027-11-20");
    assert.equal((await service.runReminders(false)).sent[0]!.days, 30);
  });

  it("a renewal starts the day after and stops the old order's reminders", async () => {
    const { service, setToday } = setup();
    const first = await service.create(input);
    const next = await service.renew(first.id, { termYears: 3, totalMinor: 8_000_000, billing: "annual" });
    assert.equal(next.startDate, "2027-12-15");
    assert.equal(next.endDate, "2030-12-14");
    assert.equal((await service.get(first.id)).status, "renewed");
    setToday("2027-11-20");
    assert.equal((await service.runReminders(true)).sent.length, 0);
  });
});

describe("evaluation tenants (SAS-05)", () => {
  function setup() {
    const docs = new MemoryDocStore();
    const tenants = new MemoryTenantStore(productTenants());
    const { fake, created } = itopWithOrgs();
    const { issuer, issued } = fakeIssuer();
    const mailer = new FakeMailer();
    let today = new Date("2026-12-04T09:00:00Z");
    const service = new EvaluationsService({
      store: docs,
      tenants,
      client: fake.asClient(),
      flags: new FeatureFlags(docs),
      tenancy: true,
      days: 30,
      issuer,
      mailer,
      productName: "Arcus",
      now: () => today,
    });
    return { service, tenants, created, issued, mailer, setToday: (d: string) => (today = new Date(`${d}T09:00:00Z`)) };
  }

  it("creates a tenant with demo data and an evaluation licence, for 30 days", async () => {
    const { service, tenants, created, issued } = setup();
    const e = await service.start({ tenantId: "prospect", company: "Prospect LLC", domains: ["prospect.example"], contactEmail: "it@prospect.example" });
    assert.equal(e.expiresOn, "2027-01-02");
    assert.equal(issued[0]!.type, "evaluation");
    assert.equal((await tenants.list()).find((t) => t.id === "prospect")!.name, "Prospect LLC (evaluation)");
    assert.ok(created.some((c) => c.class === "Incident"));
    assert.ok(created.some((c) => c.class === "Person" && String(c.fields["email"]).endsWith("@prospect.example")));
    assert.equal(e.demoData.failed.length, 0);
    assert.ok(e.demoData.created >= 10);
  });

  it("warns a week before, switches the tenant off after the last day, and an extension brings it back", async () => {
    const { service, tenants, mailer, setToday } = setup();
    await service.start({ tenantId: "prospect", company: "Prospect LLC", domains: ["prospect.example"], contactEmail: "it@prospect.example", demoData: false });
    setToday("2026-12-28");
    assert.deepEqual((await service.sweep(false)).warned, ["prospect"]);
    assert.equal(mailer.sent[0]!.to, "it@prospect.example");
    assert.deepEqual((await service.sweep(false)).warned, []);
    setToday("2027-01-03");
    assert.deepEqual((await service.sweep(true)).expired, ["prospect"]);
    assert.equal((await tenants.list()).find((t) => t.id === "prospect")!.status, "active");
    await service.sweep(false);
    assert.equal((await tenants.list()).find((t) => t.id === "prospect")!.status, "disabled");
    const extended = await service.extend("prospect", 14);
    assert.equal(extended.status, "active");
    assert.equal((await tenants.list()).find((t) => t.id === "prospect")!.status, "active");
    await assert.rejects(service.extend("prospect", 30), /at most 60 days/);
  });
});

describe("orders and evaluations (routes)", async () => {
  const { send, ann, root } = await tenantApp();

  it("are for the platform operator, behind their flags", async () => {
    assert.equal((await send("GET", "/api/platform/orders", ann)).statusCode, 403);
    const off = await send("GET", "/api/platform/orders", root);
    assert.equal((off.json() as { error: { code: string } }).error.code, "FEATURE_OFF");
    await send("PUT", "/api/admin/feature-flags/platform", root, { flags: { order_to_cash: true, evaluation_tenants: true } });
    assert.equal((await send("GET", "/api/platform/orders", root)).statusCode, 200);
    assert.equal((await send("GET", "/api/platform/evaluations", root)).statusCode, 200);
    const bad = await send("POST", "/api/platform/orders", root, { customer: "x" });
    assert.equal(bad.statusCode, 400);
    const run = await send("POST", "/api/platform/orders/reminders", root, {});
    assert.equal((run.json() as { dryRun: boolean }).dryRun, true);
  });
});
