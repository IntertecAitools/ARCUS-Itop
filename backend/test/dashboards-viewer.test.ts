import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { runAs, type Caller, type TenantScope } from "../src/core/request-context.js";
import { Dashboards } from "../src/platform/dashboards/dashboards.service.js";
import { ObjectsService } from "../src/platform/objects/objects.service.js";
import { scopeOql } from "../src/platform/tenancy/oql-scope.js";
import { ScopeRules } from "../src/platform/tenancy/scope-rules.js";
import { TenantScopedClient } from "../src/platform/tenancy/scoped-client.js";
import { CmdbSchema } from "../src/schema/load.js";
import { CurrentContact } from "../src/shared/current-contact.js";
import { FakeItopClient, getResponse, sampleNavigation, testConfig } from "./helpers.js";

/**
 * The shipped dashboards, for the person looking at them.
 *
 * "My requests" on the Welcome page failed for every customer user (iTop:
 * "Ambiguous filter code - found 'status'") and never said whose requests it
 * wanted.
 */

const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");
const DASHBOARDS = resolve(SCHEMA_DIR, "cmdb-dashboards.json");
const schema = CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));
const rules = new ScopeRules(schema);

const ACME: TenantScope = { id: "acme", name: "Acme", orgIds: [10, 11] };

const caller = (contactId: number): Caller => ({
  userId: 5,
  login: "ann",
  contactId,
  name: "Ann",
  email: "",
  kind: "staff",
  profiles: ["Support Agent"],
  isAdmin: false,
  allowedOrgIds: [],
  orgId: 10,
  credentials: { user: "ann", password: "pw" },
});

const myRequests = getResponse([{ class: "UserRequest", id: 100, fields: { id: "100", friendlyname: "R-000100" } }], 1);

function dashboards(fake: FakeItopClient): Dashboards {
  const client = new TenantScopedClient(fake.asClient(), schema).asClient();
  return Dashboards.fromFile(
    DASHBOARDS,
    new ObjectsService(client, schema, "test"),
    schema,
    new CurrentContact(client, "service"),
  );
}

describe('"My requests" on the Welcome dashboard', () => {
  it("lists the signed-in person's open requests, within their customer", async () => {
    const fake = new FakeItopClient().on("core/get", myRequests);

    const data = await runAs(caller(77), () => dashboards(fake).compute("WelcomeMenuPage", "12"), ACME);

    assert.equal(data.kind, "list");
    if (data.kind === "list") assert.equal(data.total, 1);
    assert.equal(fake.calls.length, 1);
    assert.equal(
      fake.calls[0]!.params["key"],
      'SELECT UserRequest WHERE id IN (SELECT UserRequest AS i WHERE i.agent_id = 77 AND i.status NOT IN ("closed", "resolved"))' +
        " AND UserRequest.org_id IN (10,11)",
    );
  });

  it("is empty, not an error or everyone's unassigned requests, for someone with no contact", async () => {
    const fake = new FakeItopClient().on("core/get", getResponse([], 0));

    const data = await runAs(caller(0), () => dashboards(fake).compute("WelcomeMenuPage", "12"), ACME);

    assert.deepEqual(data.kind === "list" && [data.total, data.items], [0, []]);
    assert.match(String(fake.calls[0]!.params["key"]), /i\.agent_id = -1 /);
  });

  it("names the viewer through the API too", async () => {
    const fake = new FakeItopClient().on("core/get", (params) =>
      params["class"] === "User"
        ? getResponse([{ class: "UserLocal", id: 1, fields: { id: "1", contactid: "42" } }], 1)
        : myRequests,
    );
    const { app } = buildApp(testConfig({ dashboardsPath: DASHBOARDS }), {
      client: fake.asClient(),
      schema,
      navigation: sampleNavigation(schema),
    });
    after(() => app.close());

    const response = await app.inject({ method: "GET", url: "/api/dashboards/WelcomeMenuPage/dashlets/12" });

    assert.equal(response.statusCode, 200, response.body);
    assert.ok(fake.calls.some((c) => String(c.params["key"]).includes("i.agent_id = 42 ")));
  });
});

describe("every shipped dashboard query", () => {
  const file = JSON.parse(readFileSync(DASHBOARDS, "utf8")) as {
    dashboards: Record<string, { dashlets: { id: string; oql?: string }[] }>;
  };
  const queries = Object.entries(file.dashboards).flatMap(([id, d]) =>
    d.dashlets.flatMap((x) => (x.oql ? [{ where: `${id} ${x.id}`, oql: x.oql }] : [])),
  );

  it("asks for no parameter but the viewer's contact", () => {
    assert.ok(queries.length > 20);
    for (const { where, oql } of queries) {
      const parameters = oql.replace(/"[^"]*"|'[^']*'/g, "").match(/:[A-Za-z_]\w*/g) ?? [];
      assert.deepEqual(parameters.filter((p) => p !== ":current_contact_id"), [], where);
    }
  });

  it("names the table of every column once it uses an alias, so a customer's limit does not confuse iTop", () => {
    for (const { where, oql } of queries) {
      const alias = /^SELECT (\w+) AS (\w+) WHERE /.exec(oql);
      if (!alias || /\bJOIN\b/.test(oql)) continue;
      const scoped = scopeOql(oql, rules, ACME.orgIds);
      assert.ok(scoped.includes(oql), where);
      const condition = oql.slice(alias[0].length).replace(/"[^"]*"|'[^']*'|:\w+/g, "");
      const bare = [...condition.matchAll(/(?<![\w.])[A-Za-z_]\w*(?!\w|\s*[.(])/g)]
        .map((m) => m[0])
        .filter((w) => schema.get(alias[1]!)?.fields[w]);
      assert.deepEqual(bare, [], `${where}: ${oql}`);
    }
  });
});
