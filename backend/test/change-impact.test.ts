import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runAs, type Caller } from "../src/core/request-context.js";
import { ChangeImpactService } from "../src/modules/changes/index.js";
import { impactClashes, reachOf } from "../src/modules/changes/impact.js";
import { IMPACT_CACHE_MS, IMPACT_ROOT_CAP } from "../src/modules/changes/impact.service.js";
import type { CalendarChange, ChangeCalendar, CalendarQuery } from "../src/modules/changes/changes.types.js";
import type { ItopResult } from "../src/itop/types.js";
import { FakeItopClient, getResponse } from "./helpers.js";

const TZ = "Europe/Paris";

const staff: Caller = {
  userId: 5,
  login: "cab.member",
  contactId: 41,
  name: "CAB Member",
  kind: "staff",
  profiles: ["Change Approver"],
  isAdmin: false,
  allowedOrgIds: [],
  orgId: 1,
  email: "",
};

function cal(
  id: string,
  start: string,
  end: string,
  cis: string[],
  status: CalendarChange["status"] = "planned",
): CalendarChange {
  return {
    id,
    ref: `C-${id}`,
    title: `Change ${id}`,
    type: "normal",
    status,
    start,
    end,
    organization: { id: "1", name: "Demo" },
    team: null,
    cis: cis.map((c) => ({ id: c, name: `CI ${c}` })),
    services: [],
    outage: false,
    risk: null,
    clashes: [],
    blackouts: [],
  };
}

describe("reachOf", () => {
  const base = { cis: 1, affected: 0, services: 0, applications: 0, businessProcesses: 0, customers: 0 };

  it("is one team when nothing else depends on the CIs", () => {
    assert.equal(reachOf(base).reach, "one-team");
    assert.equal(reachOf(base).reason, "Nothing else depends on its CIs.");
    assert.equal(reachOf({ ...base, cis: 0 }).reason, "It has no CIs yet.");
    assert.equal(reachOf({ ...base, affected: 3 }).reason, "It reaches 3 other CIs, but no service.");
  });

  it("is one service, then several, as services and applications add up", () => {
    assert.equal(reachOf({ ...base, services: 1 }).reach, "one-service");
    assert.equal(reachOf({ ...base, applications: 1, customers: 1 }).reason, "It reaches one service, used by one customer.");
    assert.equal(reachOf({ ...base, services: 1, applications: 1 }).reach, "several");
    assert.equal(reachOf({ ...base, services: 4 }).reason, "It reaches 4 services or applications.");
  });

  it("is the business with a business process or two customers", () => {
    assert.equal(reachOf({ ...base, services: 1, customers: 2 }).reach, "business");
    const r = reachOf({ ...base, businessProcesses: 1, customers: 1 });
    assert.equal(r.reach, "business");
    assert.equal(r.reason, "It reaches 1 business process and 1 customer.");
  });
});

describe("impactClashes", () => {
  it("keeps the calendar's clashes and adds changes on an affected CI", () => {
    const self = cal("1", "2026-12-10T20:00:00.000Z", "2026-12-10T22:00:00.000Z", ["10"]);
    const sameCi = cal("2", "2026-12-10T21:00:00.000Z", "2026-12-10T23:00:00.000Z", ["10"]);
    const downstream = cal("3", "2026-12-10T21:30:00.000Z", "", ["20"]);
    const later = cal("4", "2026-12-10T22:00:00.000Z", "2026-12-10T23:00:00.000Z", ["20"]); // starts as self ends
    const rejected = cal("5", "2026-12-10T20:30:00.000Z", "2026-12-10T21:00:00.000Z", ["20"], "rejected");
    self.clashes = [{ changeId: "2", ref: "C-2", on: [{ kind: "ci", name: "CI 10" }] }];

    const out = impactClashes(self, [self, sameCi, downstream, later, rejected], [{ id: "20", name: "app-20" }]);
    assert.deepEqual(
      out.map((c) => [c.ref, c.on]),
      [
        ["C-2", [{ kind: "ci", name: "CI 10" }]],
        ["C-3", [{ kind: "affected", name: "CI 20" }]],
      ],
    );
  });

  it("finds nothing for a change with no planned start", () => {
    const self = cal("1", "", "", ["10"]);
    assert.deepEqual(impactClashes(self, [self, cal("2", "2026-12-10T21:00:00.000Z", "", ["20"])], [{ id: "20", name: "x" }]), []);
  });
});

/** A small CMDB: change 7 works on db01 (Server 10); db01 runs app (11) of Payroll (solution 12). */
function cmdb(overrides: { links?: ItopResult; related?: (p: Record<string, unknown>) => ItopResult } = {}) {
  return new FakeItopClient()
    .on("core/get", (params) => {
      const cls = params["class"];
      const key = String(params["key"]);
      if (cls === "Change") {
        return getResponse([
          { class: "NormalChange", id: 7, fields: { ref: "C-7", title: "Patch db01", status: "plannedscheduled", start_date: "2026-12-10 21:00:00", end_date: "2026-12-10 23:00:00" } },
        ]);
      }
      if (cls === "lnkFunctionalCIToTicket" && key.includes("JOIN Incident")) {
        return getResponse([{ class: "lnkFunctionalCIToTicket", id: 90, fields: { ticket_id: 300, functionalci_id: 11 } }]);
      }
      if (cls === "lnkFunctionalCIToTicket") {
        return (
          overrides.links ??
          getResponse([
            { class: "lnkFunctionalCIToTicket", id: 1, fields: { functionalci_id: 10, functionalci_name: "db01", functionalci_id_finalclass_recall: "Server" } },
          ])
        );
      }
      if (cls === "lnkFunctionalCIToService") {
        return getResponse([
          { class: "lnkFunctionalCIToService", id: 1, fields: { functionalci_id: 12, service_id: 5, service_name: "Payroll" } },
        ]);
      }
      if (cls === "lnkCustomerContractToService") {
        return getResponse([
          { class: "lnkCustomerContractToService", id: 1, fields: { customercontract_id: 40, service_id: 5, service_name: "Payroll" } },
          { class: "lnkCustomerContractToService", id: 2, fields: { customercontract_id: 41, service_id: 5, service_name: "Payroll" } },
          { class: "lnkCustomerContractToService", id: 3, fields: { customercontract_id: 42, service_id: 5, service_name: "Payroll" } },
        ]);
      }
      if (cls === "CustomerContract") {
        return getResponse([
          { class: "CustomerContract", id: 40, fields: { name: "Acme gold", org_id: 3, organization_name: "Acme", status: "production", start_date: "2026-01-01", end_date: "2026-12-31" } },
          // Ended before the change runs: not a customer of this change.
          { class: "CustomerContract", id: 41, fields: { name: "Old deal", org_id: 4, organization_name: "Globex", status: "production", start_date: "2025-01-01", end_date: "2026-06-30" } },
          { class: "CustomerContract", id: 42, fields: { name: "Retired", org_id: 5, organization_name: "Initech", status: "obsolete", start_date: "", end_date: "" } },
        ]);
      }
      if (cls === "Incident") {
        return getResponse([{ class: "Incident", id: 300, fields: { ref: "I-300", title: "Payroll slow", status: "assigned", priority: "2" } }]);
      }
      throw new Error(`unexpected core/get ${String(cls)}`);
    })
    .on(
      "core/get_related",
      overrides.related ??
        (() => ({
          code: 0,
          message: "Scope: 1",
          objects: {
            "Server::10": { code: 0, message: "", class: "Server", key: "10", fields: { id: "10", friendlyname: "db01" } },
            "PCSoftware::11": { code: 0, message: "", class: "PCSoftware", key: "11", fields: { id: "11", friendlyname: "pg on db01" } },
            "ApplicationSolution::12": { code: 0, message: "", class: "ApplicationSolution", key: "12", fields: { id: "12", friendlyname: "Payroll app" } },
          },
          relations: {
            "Server::10": [{ key: "PCSoftware::11" }],
            "PCSoftware::11": [{ key: "ApplicationSolution::12" }],
          },
        })),
    );
}

function calendarOf(items: CalendarChange[]) {
  const asked: CalendarQuery[] = [];
  return {
    asked,
    calendar: async (q: CalendarQuery): Promise<ChangeCalendar> => {
      asked.push(q);
      return { from: q.from, to: q.to, items, blackouts: [], options: { teams: [], cis: [], services: [], organizations: [] }, truncated: false };
    },
  };
}

describe("ChangeImpactService", () => {
  it("follows the change's CIs and gathers services, customers in force, incidents and clashes", async () => {
    const client = cmdb();
    const self = cal("7", "2026-12-10T20:00:00.000Z", "2026-12-10T22:00:00.000Z", ["10"]);
    const other = cal("8", "2026-12-10T21:00:00.000Z", "", ["11"]);
    const calendar = calendarOf([self, other]);
    const service = new ChangeImpactService(client.asClient(), calendar, TZ, () => Date.parse("2026-12-01T00:00:00Z"));

    const impact = await runAs(staff, () => service.impact(7, 5));

    const related = client.calls.find((c) => c.verb === "core/get_related")!;
    assert.equal(related.params["key"], "SELECT FunctionalCI WHERE id IN (10)");
    assert.equal(related.params["direction"], "down");
    assert.equal(related.params["depth"], 5);

    assert.deepEqual(impact.cis, [{ id: "10", class: "Server", name: "db01" }]);
    assert.deepEqual(impact.affected.map((a) => a.name), ["Payroll app", "pg on db01"]);
    assert.deepEqual(impact.graph.roots, [{ class: "Server", id: 10 }]);
    assert.equal(impact.graph.edges.length, 2);
    assert.deepEqual(impact.services, [{ id: "5", name: "Payroll", via: ["Payroll app"] }]);
    assert.deepEqual(impact.applications, [{ id: "12", name: "Payroll app" }]);
    assert.deepEqual(
      impact.customers.map((c) => [c.name, c.contracts.map((k) => k.name)]),
      [["Acme", ["Acme gold"]]],
    );
    assert.deepEqual(impact.openIncidents, [
      { id: "300", ref: "I-300", title: "Payroll slow", status: "assigned", priority: "2", cis: ["pg on db01"] },
    ]);
    assert.equal(impact.scheduled, true);
    assert.deepEqual(calendar.asked, [{ from: "2026-12-10T20:00:00.000Z", to: "2026-12-10T22:00:00.000Z" }]);
    assert.deepEqual(impact.clashes.map((c) => [c.ref, c.on]), [["C-8", [{ kind: "affected", name: "CI 11" }]]]);
    // A service and an application: several services.
    assert.equal(impact.reach, "several");
  });

  it("reuses the answer for a while, per user, and works it out again on refresh", async () => {
    let now = Date.parse("2026-12-01T00:00:00Z");
    const client = cmdb();
    const service = new ChangeImpactService(client.asClient(), calendarOf([]), TZ, () => now);
    const related = () => client.calls.filter((c) => c.verb === "core/get_related").length;

    await runAs(staff, () => service.impact(7, 5));
    await runAs(staff, () => service.impact(7, 5));
    assert.equal(related(), 1);
    await runAs({ ...staff, login: "someone.else" }, () => service.impact(7, 5));
    assert.equal(related(), 2);
    await runAs(staff, () => service.impact(7, 3));
    assert.equal(related(), 3);
    await runAs(staff, () => service.impact(7, 5, true));
    assert.equal(related(), 4);
    now += IMPACT_CACHE_MS + 1;
    await runAs(staff, () => service.impact(7, 5));
    assert.equal(related(), 5);
  });

  it("asks iTop nothing about impact for a change without CIs", async () => {
    const client = cmdb({ links: getResponse([]) });
    const service = new ChangeImpactService(client.asClient(), calendarOf([]), TZ);
    const impact = await runAs(staff, () => service.impact(7, 5));
    assert.equal(client.calls.some((c) => c.verb === "core/get_related"), false);
    assert.deepEqual(impact.cis, []);
    assert.deepEqual(impact.affected, []);
    assert.equal(impact.reach, "one-team");
    assert.equal(impact.reachReason, "It has no CIs yet.");
  });

  it("follows at most the first CIs of a very large change", async () => {
    const many = Array.from({ length: IMPACT_ROOT_CAP + 5 }, (_, i) => ({
      class: "lnkFunctionalCIToTicket",
      id: i + 1,
      fields: { functionalci_id: 1000 + i, functionalci_name: `ci-${String(i).padStart(3, "0")}`, functionalci_id_finalclass_recall: "Server" },
    }));
    const client = cmdb({ links: getResponse(many), related: () => ({ code: 0, message: "", objects: {}, relations: {} }) });
    const service = new ChangeImpactService(client.asClient(), calendarOf([]), TZ);
    const impact = await runAs(staff, () => service.impact(7, 5));
    assert.equal(impact.cis.length, IMPACT_ROOT_CAP);
    assert.equal(impact.cisTruncated, true);
    const key = String(client.calls.find((c) => c.verb === "core/get_related")!.params["key"]);
    assert.equal(key.split(",").length, IMPACT_ROOT_CAP);
    // A root iTop did not return is still drawn.
    assert.equal(impact.graph.nodes.length, IMPACT_ROOT_CAP);
  });
});
