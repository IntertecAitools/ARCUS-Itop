import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { buildApp } from "../src/app.js";
import { runAs, type Caller } from "../src/core/request-context.js";
import { DirectoryService } from "../src/modules/directory/index.js";
import { ObjectsService } from "../src/platform/objects/objects.service.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, testConfig } from "./helpers.js";

/** The real generated schema: lnkPersonToTeam and ContactType as iTop has them. */
const schema = CmdbSchema.fromFile(fileURLToPath(new URL("../../cmdb-schema/cmdb-schema.json", import.meta.url)));

type Row = { class: string; id: number; fields: Record<string, unknown> };

/**
 * A team of two (Ann, Bob) in a tiny in-memory iTop, answering the reads the
 * directory makes and applying its writes; `roles` are the ContactTypes.
 */
function fakeDirectory(roles: Array<{ id: number; name: string }> = []) {
  const fake = new FakeItopClient();
  const rows: Row[] = [
    { class: "Team", id: 10, fields: { name: "Network", status: "active", org_id: "1", org_name: "Demo" } },
    ...roles.map((r) => ({ class: "ContactType", id: r.id, fields: { name: r.name } })),
    { class: "lnkPersonToTeam", id: 501, fields: { team_id: "10", person_id: "1", role_id: "0" } },
    { class: "lnkPersonToTeam", id: 502, fields: { team_id: "10", person_id: "2", role_id: "0" } },
  ];
  const people: Record<string, string> = { "1": "Ann Agent", "2": "Bob Builder" };
  let nextId = 900;
  /** What iTop would return for a row: its external fields filled in. */
  const view = (r: Row): Row => {
    if (r.class !== "lnkPersonToTeam") return r;
    const role = rows.find((x) => x.class === "ContactType" && String(x.id) === String(r.fields["role_id"]));
    return {
      ...r,
      fields: {
        ...r.fields,
        person_id_friendlyname: people[String(r.fields["person_id"])],
        role_name: role ? role.fields["name"] : "",
      },
    };
  };
  fake.on("core/get", (params) => {
    const cls = String(params["class"]);
    const key = params["key"];
    let found = rows.filter((r) => r.class === cls);
    if (typeof key === "number" || /^\d+$/.test(String(key))) {
      found = found.filter((r) => r.id === Number(key));
    } else {
      const oql = String(key);
      const team = /team_id = (\d+)/.exec(oql)?.[1];
      const person = /person_id = (\d+)/.exec(oql)?.[1];
      const name = /name = '([^']*)'/.exec(oql)?.[1];
      if (team) found = found.filter((r) => String(r.fields["team_id"]) === team);
      if (person) found = found.filter((r) => String(r.fields["person_id"]) === person);
      if (name !== undefined) found = found.filter((r) => String(r.fields["name"]).toLowerCase() === name.toLowerCase());
    }
    return getResponse(found.map(view));
  });
  fake.on("core/create", (params) => {
    const row = { class: String(params["class"]), id: nextId++, fields: { ...(params["fields"] as object) } };
    rows.push(row);
    return getResponse([row]);
  });
  fake.on("core/update", (params) => {
    const row = rows.find((r) => r.class === params["class"] && r.id === Number(params["key"]))!;
    Object.assign(row.fields, params["fields"]);
    return getResponse([view(row)]);
  });
  const directory = new DirectoryService(new ObjectsService(fake.asClient(), schema, "test"));
  const writes = () =>
    fake.calls
      .filter((c) => c.verb !== "core/get")
      .map((c) => `${c.verb} ${String(c.params["class"])} ${JSON.stringify(c.params["fields"])}`);
  return { fake, directory, rows, writes };
}

describe("team leaders", () => {
  it("creates the Team leader role the first time someone is made one, and shows it on the member", async () => {
    const { directory, writes } = fakeDirectory();
    const team = await directory.setTeamLeader("10", "1", true);
    assert.deepEqual(writes(), [
      'core/create ContactType {"name":"Team leader"}',
      'core/update lnkPersonToTeam {"role_id":900}',
    ]);
    assert.deepEqual(team.members, [
      { id: "1", name: "Ann Agent", role: "Team leader", teamLeader: true },
      { id: "2", name: "Bob Builder", role: undefined, teamLeader: false },
    ]);
  });

  it("reuses the role once it exists", async () => {
    const { directory, writes } = fakeDirectory([{ id: 3, name: "Team leader" }]);
    await directory.setTeamLeader("10", "1", true);
    await directory.setTeamLeader("10", "2", true);
    assert.deepEqual(writes(), [
      'core/update lnkPersonToTeam {"role_id":3}',
      'core/update lnkPersonToTeam {"role_id":3}',
    ]);
  });

  it("unmarks a team leader, and leaves a role set some other way alone", async () => {
    const { directory, rows, writes } = fakeDirectory([
      { id: 3, name: "Team leader" },
      { id: 4, name: "Escalation contact" },
    ]);
    rows.find((r) => r.id === 501)!.fields["role_id"] = "3";
    rows.find((r) => r.id === 502)!.fields["role_id"] = "4";

    const team = await directory.setTeamLeader("10", "1", false);
    assert.equal(team.members?.[0]?.teamLeader, false);
    // Not a team leader already: nothing to undo, and the other role stays.
    await directory.setTeamLeader("10", "2", false);
    assert.deepEqual(writes(), ['core/update lnkPersonToTeam {"role_id":0}']);
    assert.equal(rows.find((r) => r.id === 502)!.fields["role_id"], "4");
  });

  it("does nothing when the member already has the role asked for", async () => {
    const { directory, rows, writes } = fakeDirectory([{ id: 3, name: "team leader" }]);
    rows.find((r) => r.id === 501)!.fields["role_id"] = "3";
    const team = await directory.setTeamLeader("10", "1", true);
    assert.deepEqual(writes(), []);
    // iTop matches names whatever their case, so this one counts.
    assert.equal(team.members?.[0]?.teamLeader, true);
  });

  it("lets only an administrator choose team leaders", async () => {
    const { directory, writes } = fakeDirectory([{ id: 3, name: "Team leader" }]);
    const caller = (isAdmin: boolean): Caller => ({
      userId: 5,
      login: "sam",
      contactId: 1,
      name: "Sam",
      email: "",
      kind: "staff",
      profiles: [isAdmin ? "Administrator" : "Support Agent"],
      isAdmin,
      allowedOrgIds: [],
      orgId: 1,
      credentials: { user: "sam", password: "pw" },
    });
    await assert.rejects(() => runAs(caller(false), () => directory.setTeamLeader("10", "1", true)), /Only administrators/);
    assert.deepEqual(writes(), []);
    await runAs(caller(true), () => directory.setTeamLeader("10", "1", true));
    assert.deepEqual(writes(), ['core/update lnkPersonToTeam {"role_id":3}']);
  });

  it("refuses someone who is not in the team", async () => {
    const { directory, writes } = fakeDirectory();
    await assert.rejects(() => directory.setTeamLeader("10", "99", true), /is not in team 10/);
    assert.deepEqual(writes(), []);
  });
});

describe("PATCH /api/teams/:id/members/:personId", () => {
  function app(fake: FakeItopClient) {
    const built = buildApp(testConfig(), {
      client: fake.asClient(),
      schema,
      navigation: sampleNavigation(schema),
      dashboards: sampleDashboards(fake.asClient(), schema),
    });
    after(async () => {
      await built.app.close();
    });
    return built.app;
  }

  it("marks a member as team leader and answers with the team", async () => {
    const { fake } = fakeDirectory([{ id: 3, name: "Team leader" }]);
    const response = await app(fake).inject({
      method: "PATCH",
      url: "/api/teams/10/members/2",
      payload: { teamLeader: true },
    });
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(
      response.json().members.map((m: { name: string; teamLeader: boolean }) => [m.name, m.teamLeader]),
      [
        ["Ann Agent", false],
        ["Bob Builder", true],
      ],
    );
  });

  it("accepts only a yes or no", async () => {
    const { fake, writes } = fakeDirectory();
    const server = app(fake);
    for (const payload of [{}, { teamLeader: "yes" }, { teamLeader: true, role: "Manager" }]) {
      const response = await server.inject({ method: "PATCH", url: "/api/teams/10/members/2", payload });
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }
    const badId = await server.inject({ method: "PATCH", url: "/api/teams/x/members/2", payload: { teamLeader: true } });
    assert.equal(badId.statusCode, 400);
    assert.deepEqual(writes(), []);
  });
});
