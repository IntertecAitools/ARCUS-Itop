import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findPreset, mapTable, PRESETS, splitName, VENDORS } from "../src/platform/migration/presets.js";
import { getResponse } from "./helpers.js";
import { defaultFake, realSchema, tenantApp } from "./product-helpers.js";

/** The headings of a ServiceNow sys_user list export, as it writes them. */
const SN_USERS = {
  fileName: "sys_user.csv",
  headings: ["user_name", "first_name", "last_name", "email", "phone", "mobile_phone", "title", "company", "employee_number", "active", "u_cost_center"],
  rows: [
    ["ann.lee", "Ann", "Lee", "Ann.Lee@Acme.test", "+971 4 000 0001", "", "Analyst", "Acme HQ", "E1", "true", "CC1"],
    ["bo.chan", "Bo", "Chan", "bo@acme.test", "", "", "", "Acme HQ", "", "false", "CC2"],
  ],
};

describe("migration importers (FUN-12): mapping", () => {
  it("covers people and organisations for all five vendors", () => {
    for (const vendor of Object.keys(VENDORS)) {
      assert.ok(findPreset(vendor, "people"), `${vendor} people`);
      assert.ok(findPreset(vendor, "organisations"), `${vendor} organisations`);
    }
    assert.ok(PRESETS.filter((p) => p.object === "computers").length >= 3);
  });

  it("every preset maps only to fields its class has", () => {
    const schema = realSchema();
    for (const p of PRESETS) {
      const info = schema.get(p.className)!;
      for (const c of p.columns) {
        const attr = c.target.split("->")[0]!;
        assert.ok(info.writable.includes(attr), `${p.vendor}/${p.object}: ${p.className}.${attr}`);
      }
    }
  });

  it("maps a ServiceNow users export: names, lower-case email, active -> status, unknown columns ignored", () => {
    const m = mapTable(findPreset("servicenow", "people")!, SN_USERS);
    assert.equal(m.className, "Person");
    assert.deepEqual(m.missing, []);
    assert.deepEqual(m.request.keys, ["email"]);
    const col = (target: string, row = 0) => m.request.rows[row]![m.request.columns.indexOf(target)];
    assert.equal(col("name"), "Lee");
    assert.equal(col("first_name"), "Ann");
    assert.equal(col("email"), "ann.lee@acme.test");
    assert.equal(col("org_id->name"), "Acme HQ");
    assert.equal(col("status"), "active");
    assert.equal(col("status", 1), "inactive");
    assert.deepEqual(m.ignored, ["user_name", "u_cost_center"]);
    assert.equal(m.used["email"], "email");
  });

  it("splits a full name when there are no name columns (Jira), and says what is missing", () => {
    assert.deepEqual(splitName("Lee, Ann"), { first: "Ann", last: "Lee" });
    assert.deepEqual(splitName("Mary Ann  Lee"), { first: "Mary Ann", last: "Lee" });
    const m = mapTable(findPreset("jira", "people")!, {
      headings: ["Display name", "Email address", "Organization"],
      rows: [["Sam Rivera", "sam@acme.test", "Acme HQ"]],
    });
    assert.deepEqual(m.request.rows[0], ["Rivera", "Sam", "sam@acme.test", "Acme HQ"]);
    const bad = mapTable(findPreset("freshservice", "people")!, { headings: ["First Name"], rows: [] });
    assert.ok(bad.missing.some((x) => x.startsWith("email")));
  });

  it("maps asset states to ours (ManageEngine workstations)", () => {
    const m = mapTable(findPreset("manageengine", "computers")!, {
      headings: ["Workstation Name", "Service Tag", "Site", "Asset State", "Product Type"],
      rows: [
        ["WS-001", "SN1", "Acme HQ", "In Use", "Laptop"],
        ["WS-002", "SN2", "Acme HQ", "In Store", "Desktop"],
        ["WS-003", "SN3", "Acme HQ", "Disposed", "Workstation"],
      ],
    });
    const status = m.request.columns.indexOf("status");
    const type = m.request.columns.indexOf("type");
    assert.deepEqual(m.request.rows.map((r) => [r[status], r[type]]), [
      ["production", "laptop"],
      ["stock", "desktop"],
      ["obsolete", "desktop"],
    ]);
  });
});

describe("migration importers (routes)", async () => {
  const fake = defaultFake();
  fake.on("core/get", (p) =>
    p["class"] === "Organization" ? getResponse([{ class: "Organization", id: 10, fields: { name: "Acme HQ", org_id: 10 } }]) : getResponse([]),
  );
  const { send, ann } = await tenantApp({ fake });

  it("lists the importers, previews a ServiceNow export through the import wizard", async () => {
    const sources = await send("GET", "/api/admin/migration/sources", ann);
    assert.equal(sources.statusCode, 200);
    assert.ok((sources.json() as { sources: unknown[] }).sources.length >= 13);
    const preview = await send("POST", "/api/admin/migration/servicenow/people/preview", ann, SN_USERS);
    assert.equal(preview.statusCode, 200, preview.body);
    const body = preview.json() as { mapping: { ignored: string[] }; plan: { className: string; rows: { action: string }[] } };
    assert.equal(body.plan.className, "Person");
    assert.equal(body.plan.rows.length, 2);
    assert.deepEqual(body.mapping.ignored, ["user_name", "u_cost_center"]);
    assert.equal((await send("POST", "/api/admin/migration/servicenow/tickets/preview", ann, SN_USERS)).statusCode, 400);
    assert.equal((await send("POST", "/api/admin/migration/jira/computers/map", ann, SN_USERS)).statusCode, 404);
    const missing = await send("POST", "/api/admin/migration/freshservice/people/preview", ann, { headings: ["First Name"], rows: [["x"]] });
    assert.equal(missing.statusCode, 400);
  });
});
