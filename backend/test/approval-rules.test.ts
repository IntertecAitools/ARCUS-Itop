import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { AppError } from "../src/core/errors.js";
import type { ItopClient } from "../src/itop/client.js";
import {
  buildApprovers,
  buildStandIns,
  decisionFromItop,
  decisionToItop,
  parseApprovers,
  parseStandIns,
} from "../src/platform/approvals/approval-rules.oql.js";
import { ApprovalRulesService } from "../src/platform/approvals/approval-rules.service.js";
import type { ApprovalRuleInput } from "../src/platform/approvals/approval-rules.types.js";
import { FakeItopClient, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

const none = () => undefined;

/* ------------------------------------------------------------------------ *
 * Approvers <-> OQL
 * ------------------------------------------------------------------------ */

describe("approver queries", () => {
  it("turns every kind of approver into one Person query, and reads it back", () => {
    const oql = buildApprovers(
      [
        { kind: "manager" },
        { kind: "team_members", teamIds: [4, 7] },
        { kind: "team_leads", teamIds: [9] },
        { kind: "people", ids: [3, 5, 3] },
      ],
      none,
    );
    assert.equal(
      oql,
      "SELECT Person WHERE " +
        "id IN (SELECT Person AS m JOIN Person AS e ON e.manager_id = m.id WHERE e.id = :this->caller_id) OR " +
        "id IN (SELECT Person AS p JOIN lnkPersonToTeam AS l ON l.person_id = p.id WHERE l.team_id IN (4, 7) AND p.status = 'active') OR " +
        "id IN (SELECT Person AS p JOIN lnkPersonToTeam AS l ON l.person_id = p.id WHERE l.team_id IN (9) " +
        "AND l.role_name = 'Team leader' AND p.status = 'active') OR " +
        "id IN (3, 5)",
    );
    assert.deepEqual(parseApprovers(oql), {
      personIds: [3, 5],
      manager: true,
      memberTeamIds: [4, 7],
      leadTeamIds: [9],
      kept: [],
    });
  });

  it("round-trips each kind on its own", () => {
    const cases = [
      [{ kind: "manager" as const }],
      [{ kind: "people" as const, ids: [12] }],
      [{ kind: "team_members" as const, teamIds: [2] }],
      [{ kind: "team_leads" as const, teamIds: [2, 3] }],
    ];
    for (const input of cases) {
      const parsed = parseApprovers(buildApprovers(input, none));
      assert.equal(parsed.kept.length, 0, JSON.stringify(input));
      assert.equal(buildApprovers(input, none), buildApprovers(fromParsed(parsed), none));
    }
  });

  it("reads the queries iTop's samples and our approvals test write", () => {
    assert.deepEqual(
      parseApprovers(
        "SELECT Person AS manager JOIN Person AS employee ON employee.manager_id = manager.id WHERE\n            employee.id=:this->caller_id\n        ",
      ),
      { personIds: [], manager: true, memberTeamIds: [], leadTeamIds: [], kept: [] },
    );
    assert.deepEqual(parseApprovers("SELECT Person WHERE id = 42").personIds, [42]);
    assert.deepEqual(parseApprovers("SELECT Person WHERE id IN (1,2)").personIds, [1, 2]);
    assert.deepEqual(parseApprovers(""), { personIds: [], manager: false, memberTeamIds: [], leadTeamIds: [], kept: [] });
  });

  it("keeps parts it does not recognise, and puts them back by ref", () => {
    const parsed = parseApprovers("SELECT Person WHERE function = 'HR Manager' OR id = 8");
    assert.deepEqual(parsed.kept, ["function = 'HR Manager'"]);
    assert.deepEqual(parsed.personIds, [8]);
    const kept = (ref: string) => (ref === "1:0" ? parsed.kept[0] : undefined);
    assert.equal(
      buildApprovers([{ kind: "kept", ref: "1:0" }, { kind: "manager" }], kept),
      "SELECT Person WHERE (function = 'HR Manager') OR id IN (SELECT Person AS m JOIN Person AS e ON e.manager_id = m.id WHERE e.id = :this->caller_id)",
    );
    assert.throws(() => buildApprovers([{ kind: "kept", ref: "1:3" }], kept), /no longer exists/);
  });

  it("keeps a query of another shape whole, and refuses to mix it with other approvers", () => {
    const oql = "SELECT Team WHERE id = :this->team_id";
    const parsed = parseApprovers(oql);
    assert.deepEqual(parsed.kept, [oql]);
    const kept = () => oql;
    assert.equal(buildApprovers([{ kind: "kept", ref: "1:0" }], kept), oql);
    assert.throws(() => buildApprovers([{ kind: "kept", ref: "1:0" }, { kind: "manager" }], kept), /cannot be combined/);
  });

  it("does not split on an OR inside a sub-query or a quoted value", () => {
    const parsed = parseApprovers("SELECT Person WHERE id IN (SELECT Person WHERE name = 'a OR b' OR id = 2) OR id = 4");
    assert.deepEqual(parsed.personIds, [4]);
    assert.equal(parsed.kept.length, 1);
  });

  it("does not take a team-leads query with another role for a team-leads choice", () => {
    const other = "SELECT Person WHERE id IN (SELECT Person AS p JOIN lnkPersonToTeam AS l ON l.person_id = p.id WHERE l.team_id IN (9) AND l.role_name = 'Deputy' AND p.status = 'active')";
    const parsed = parseApprovers(other);
    assert.deepEqual(parsed.leadTeamIds, []);
    assert.equal(parsed.kept.length, 1);
  });
});

function fromParsed(p: ReturnType<typeof parseApprovers>) {
  return [
    ...(p.manager ? [{ kind: "manager" as const }] : []),
    ...(p.memberTeamIds.length ? [{ kind: "team_members" as const, teamIds: p.memberTeamIds }] : []),
    ...(p.leadTeamIds.length ? [{ kind: "team_leads" as const, teamIds: p.leadTeamIds }] : []),
    ...(p.personIds.length ? [{ kind: "people" as const, ids: p.personIds }] : []),
  ];
}

describe("stand-in queries", () => {
  it("turns the approver's manager and people into one query, and reads it back", () => {
    const oql = buildStandIns([{ kind: "approver_manager" }, { kind: "people", ids: [6] }], none);
    assert.equal(oql, "SELECT Person WHERE id = :approver->manager_id OR id IN (6)");
    assert.deepEqual(parseStandIns(oql), { personIds: [6], approverManager: true, kept: [] });
  });

  it("reads iTop's sample stand-in", () => {
    assert.deepEqual(parseStandIns("SELECT Person WHERE id=:approver->manager_id"), {
      personIds: [],
      approverManager: true,
      kept: [],
    });
  });
});

describe("how a level is decided", () => {
  it("maps our words to the extension's exit conditions and back", () => {
    assert.equal(decisionToItop("first_answer"), "first_reply");
    assert.equal(decisionToItop("all_approve"), "first_reject");
    assert.equal(decisionToItop("any_approve"), "first_approve");
    for (const d of ["first_answer", "all_approve", "any_approve"] as const) assert.equal(decisionFromItop(decisionToItop(d)), d);
    assert.equal(decisionFromItop("something_else"), "first_answer");
  });
});

/* ------------------------------------------------------------------------ *
 * The service, over an in-memory iTop
 * ------------------------------------------------------------------------ */

type Row = { class: string; id: number; fields: Record<string, unknown> };

/** Answers the few query shapes the service asks, from in-memory tables. */
function fakeItop(options: { extension?: boolean } = {}) {
  let nextId = 100;
  const rows: Row[] = [];
  const writes: string[] = [];
  const put = (cls: string, fields: Record<string, unknown>, id = nextId++) => {
    rows.push({ class: cls, id, fields: { ...fields } });
    return id;
  };
  const response = (found: Row[]) => ({
    code: 0,
    message: `Found: ${found.length}`,
    objects: Object.fromEntries(
      found.map((r) => [`${r.class}::${r.id}`, { code: 0, message: "", class: r.class, key: String(r.id), fields: r.fields }]),
    ),
  });
  const matches = (row: Row, where: string | undefined) => {
    if (!where) return true;
    return where.split(/\s+AND\s+/i).every((cond) => {
      const one = /^id = (\d+)$/.exec(cond);
      if (one) return row.id === Number(one[1]);
      const many = /^id IN \(([\d,\s]+)\)$/.exec(cond);
      if (many) return many[1]!.split(",").map(Number).includes(row.id);
      const text = /^(\w+) = '(.*)'$/.exec(cond);
      if (text) return String(row.fields[text[1]!] ?? "") === text[2]!.replace(/\\'/g, "'");
      throw new Error(`fake iTop cannot answer: ${cond}`);
    });
  };
  const withNames = (row: Row): Row => {
    const fields: Record<string, unknown> = { ...row.fields, friendlyname: row.fields["name"] };
    if (row.class === "ServiceSubcategory") {
      const rule = rows.find((r) => r.class === "ApprovalRule" && r.id === Number(row.fields["approvalrule_id"]));
      fields["approvalrule_name"] = rule ? rule.fields["name"] : "";
    }
    if (row.class === "ApprovalRule") {
      const window = rows.find((r) => r.class === "CoverageWindow" && r.id === Number(row.fields["coveragewindow_id"]));
      fields["coveragewindow_name"] = window ? window.fields["name"] : "";
    }
    return { ...row, fields };
  };
  const client = {
    async call(verb: string, params: Record<string, unknown>) {
      const cls = String(params["class"]);
      if (options.extension === false && (cls === "ApprovalRule" || /approvalrule/.test(String(params["output_fields"] ?? "")))) {
        throw new AppError("bad_request", `iTop said: Unknown class 'ApprovalRule'`);
      }
      if (verb === "core/create") {
        writes.push(`create ${cls}`);
        return response([{ class: cls, id: put(cls, params["fields"] as Record<string, unknown>), fields: {} }]);
      }
      if (verb === "core/update") {
        writes.push(`update ${cls} ${String(params["key"])} ${JSON.stringify(params["fields"])}`);
        const row = rows.find((o) => o.class === cls && o.id === Number(params["key"]));
        Object.assign(row!.fields, params["fields"]);
        return response([]);
      }
      if (verb === "core/delete") {
        writes.push(`delete ${cls} ${String(params["key"])}`);
        const i = rows.findIndex((o) => o.class === cls && o.id === Number(params["key"]));
        rows.splice(i, 1);
        return response([]);
      }
      const m = /^SELECT (\w+)(?: WHERE (.*))?$/.exec(String(params["key"]));
      if (!m) throw new Error(`fake iTop cannot answer: ${String(params["key"])}`);
      return response(rows.filter((r) => r.class === m[1] && matches(r, m[2])).map(withNames));
    },
  };
  return { client: client as unknown as ItopClient, rows, writes, put };
}

/** A small directory: two people with accounts, a team, working hours and three request types. */
function seeded(options: { extension?: boolean } = {}) {
  const itop = fakeItop(options);
  itop.put("Person", { name: "Ann Approver" }, 3);
  itop.put("Person", { name: "Ben Boss" }, 5);
  itop.put("Team", { name: "IT Ops", status: "active", org_name: "Demo" }, 7);
  itop.put("Team", { name: "Old team", status: "inactive", org_name: "Demo" }, 8);
  itop.put("CoverageWindow", { name: "Office hours" }, 2);
  itop.put("ServiceSubcategory", { name: "New laptop", service_name: "Hardware", request_type: "service_request", status: "production", approvalrule_id: 0 }, 11);
  itop.put("ServiceSubcategory", { name: "New phone", service_name: "Hardware", request_type: "service_request", status: "production", approvalrule_id: 0 }, 12);
  itop.put("ServiceSubcategory", { name: "Old thing", service_name: "Hardware", request_type: "service_request", status: "obsolete", approvalrule_id: 0 }, 13);
  return itop;
}

const RULE: ApprovalRuleInput = {
  name: "Hardware purchases",
  description: "Manager, then IT Ops leads.",
  workingHoursId: 2,
  requestTypeIds: [11],
  levels: [
    {
      approvers: [{ kind: "manager" }],
      decision: "first_answer",
      timeLimitHours: 24,
      onTimeout: "reject",
      standIn: { who: [{ kind: "approver_manager" }], afterPercent: 50 },
    },
    {
      approvers: [{ kind: "team_leads", teamIds: [7] }, { kind: "people", ids: [3] }],
      decision: "all_approve",
      timeLimitHours: 0,
      onTimeout: "approve",
      standIn: null,
    },
  ],
};

const rule = (itop: ReturnType<typeof fakeItop>) => itop.rows.find((r) => r.class === "ApprovalRule")!;
const ruleOf = (itop: ReturnType<typeof fakeItop>, id: number) =>
  Number(itop.rows.find((r) => r.class === "ServiceSubcategory" && r.id === id)!.fields["approvalrule_id"]);

describe("ApprovalRulesService", () => {
  it("creates the rule with its two levels and sets it on the request types", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const created = await service.create(RULE);

    const f = rule(itop).fields;
    assert.equal(f["name"], "Hardware purchases");
    assert.equal(f["coveragewindow_id"], 2);
    assert.match(String(f["level1_rule"]), /e\.id = :this->caller_id/);
    assert.equal(f["level1_exit_condition"], "first_reply");
    assert.equal(f["level1_timeout"], 24);
    assert.equal(f["level1_default_approval"], "no");
    assert.equal(f["level1_substitute_query"], "SELECT Person WHERE id = :approver->manager_id");
    assert.equal(f["level1_substitute_timeout"], 50);
    assert.match(String(f["level2_rule"]), /l\.role_name = 'Team leader'/);
    assert.equal(f["level2_exit_condition"], "first_reject");
    // No time limit: nothing happens on its own, whatever was chosen.
    assert.equal(f["level2_default_approval"], "no");
    assert.equal(ruleOf(itop, 11), created.id);
    assert.equal(ruleOf(itop, 12), 0);

    assert.deepEqual(created.workingHours, { id: 2, name: "Office hours" });
    assert.deepEqual(created.requestTypes, [{ id: 11, name: "New laptop", service: "Hardware" }]);
    assert.deepEqual(created.levels[0], {
      approvers: [{ kind: "manager" }],
      decision: "first_answer",
      timeLimitHours: 24,
      onTimeout: "reject",
      standIn: { who: [{ kind: "approver_manager" }], afterPercent: 50 },
    });
    assert.deepEqual(created.levels[1]!.approvers, [
      { kind: "team_leads", teams: [{ id: 7, name: "IT Ops" }] },
      { kind: "people", people: [{ id: 3, name: "Ann Approver" }] },
    ]);
    assert.equal(created.levels[1]!.decision, "all_approve");
  });

  it("a one-level rule leaves level 2 empty, which the extension skips", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const created = await service.create({ ...RULE, levels: [RULE.levels[0]!] });
    assert.equal(rule(itop).fields["level2_rule"], "");
    assert.equal(created.levels.length, 1);
  });

  it("moves request types on update: adds new ones, takes it off the rest", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const created = await service.create(RULE);
    itop.writes.length = 0;

    const updated = await service.update(created.id, { ...RULE, requestTypeIds: [12] });
    assert.equal(ruleOf(itop, 11), 0);
    assert.equal(ruleOf(itop, 12), created.id);
    assert.deepEqual(updated.requestTypes.map((t) => t.id), [12]);
    assert.ok(itop.writes.includes(`update ServiceSubcategory 12 {"approvalrule_id":${created.id}}`), itop.writes.join(" | "));
    assert.ok(itop.writes.includes(`update ServiceSubcategory 11 {"approvalrule_id":0}`), itop.writes.join(" | "));
  });

  it("takes a request type from the rule that had it, since each has one rule", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const first = await service.create(RULE);
    const second = await service.create({ ...RULE, name: "Second" });
    assert.equal(ruleOf(itop, 11), second.id);
    assert.deepEqual((await service.get(first.id)).requestTypes, []);
  });

  it("keeps the parts set up in iTop when the rule is saved here", async () => {
    const itop = seeded();
    itop.put("ApprovalRule", {
      name: "From iTop",
      coveragewindow_id: 2,
      level1_rule: "SELECT Person WHERE function = 'HR Manager' OR id = 5",
      level1_exit_condition: "first_reply",
      level1_timeout: 70,
      level1_default_approval: "no",
      level1_substitute_query: "SELECT Person WHERE org_id = :approver->org_id",
      level1_substitute_timeout: 80,
      level2_rule: "",
    }, 50);
    const service = new ApprovalRulesService(itop.client, false);
    const read = await service.get(50);
    assert.deepEqual(read.levels[0]!.approvers, [
      { kind: "people", people: [{ id: 5, name: "Ben Boss" }] },
      { kind: "kept", ref: "1:0" },
    ]);
    assert.deepEqual(read.levels[0]!.standIn, { who: [{ kind: "kept", ref: "1:0" }], afterPercent: 80 });

    await service.update(50, {
      name: "From iTop",
      workingHoursId: 2,
      requestTypeIds: [],
      levels: [
        {
          approvers: [{ kind: "kept", ref: "1:0" }, { kind: "manager" }],
          decision: "first_answer",
          timeLimitHours: 70,
          onTimeout: "reject",
          standIn: { who: [{ kind: "kept", ref: "1:0" }], afterPercent: 80 },
        },
      ],
    });
    const f = rule(itop).fields;
    assert.match(String(f["level1_rule"]), /\(function = 'HR Manager'\)/);
    assert.match(String(f["level1_rule"]), /:this->caller_id/);
    assert.doesNotMatch(String(f["level1_rule"]), /id IN \(5\)/);
    assert.equal(f["level1_substitute_query"], "SELECT Person WHERE (org_id = :approver->org_id)");
  });

  it("takes the rule off its request types before deleting it", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const created = await service.create({ ...RULE, requestTypeIds: [11, 12] });
    itop.writes.length = 0;
    await service.remove(created.id);
    assert.deepEqual(itop.writes, [
      `update ServiceSubcategory 11 {"approvalrule_id":0}`,
      `update ServiceSubcategory 12 {"approvalrule_id":0}`,
      `delete ApprovalRule ${created.id}`,
    ]);
    await assert.rejects(() => service.remove(created.id), /No approval rule/);
  });

  it("refuses rules that would not work, before writing anything", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    const level = RULE.levels[0]!;
    const refused: Array<[ApprovalRuleInput, RegExp]> = [
      [{ ...RULE, name: "  " }, /name/],
      [{ ...RULE, levels: [{ ...level, approvers: [{ kind: "people", ids: [] }] }] }, /choose who approves/],
      [{ ...RULE, levels: [{ ...level, timeLimitHours: 0 }] }, /stand-in .* time limit/],
      [{ ...RULE, levels: [{ ...level, approvers: [{ kind: "team_members", teamIds: [999] }] }] }, /team .* no longer exists/],
      [{ ...RULE, levels: [{ ...level, approvers: [{ kind: "people", ids: [999] }] }] }, /no longer exists/],
      [{ ...RULE, workingHoursId: 999 }, /working hours/],
      [{ ...RULE, requestTypeIds: [999] }, /request type/],
      [{ ...RULE, levels: [{ ...level, approvers: [{ kind: "kept", ref: "1:0" }] }] }, /new rule cannot reuse/],
    ];
    for (const [input, message] of refused) {
      await assert.rejects(() => service.create(input), message, JSON.stringify(input.levels[0]?.approvers));
    }
    assert.deepEqual(itop.writes, []);

    await service.create(RULE);
    await assert.rejects(() => service.create(RULE), /already an approval rule called/);
  });

  it("offers the request types, working hours, active teams, and says what is not set up", async () => {
    const itop = seeded();
    const service = new ApprovalRulesService(itop.client, false);
    let options = await service.options();
    assert.deepEqual(options.requestTypes.map((t) => t.id), [11, 12]);
    assert.deepEqual(options.workingHours, [{ id: 2, name: "Office hours" }]);
    assert.deepEqual(options.teams, [{ id: 7, name: "IT Ops", organization: "Demo" }]);
    assert.equal(options.teamLeadRole, false);
    assert.equal(options.mailConfigured, false);

    itop.put("ContactType", { name: "Team leader" });
    const created = await service.create(RULE);
    options = await new ApprovalRulesService(itop.client, true).options();
    assert.equal(options.teamLeadRole, true);
    assert.equal(options.mailConfigured, true);
    assert.deepEqual(options.requestTypes.find((t) => t.id === 11)!.rule, { id: created.id, name: "Hardware purchases" });
  });

  it("says plainly when the approval extension is not installed", async () => {
    const itop = seeded({ extension: false });
    const service = new ApprovalRulesService(itop.client, false);
    await assert.rejects(
      () => service.list(),
      (error: unknown) => error instanceof AppError && error.code === "conflict" && /approval extensions/.test(error.message),
    );
  });
});

/* ------------------------------------------------------------------------ *
 * Routes: validation happens before iTop is asked
 * ------------------------------------------------------------------------ */

function app(fake: FakeItopClient) {
  const schema = sampleSchema();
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

describe("approval rule routes", () => {
  it("rejects bad input with 400 and no iTop call", async () => {
    const fake = new FakeItopClient();
    const server = app(fake);
    const base = "/api/admin/approvals/rules";
    const level = { approvers: [{ kind: "manager" }], decision: "first_answer", timeLimitHours: 0, onTimeout: "reject" };
    const good = { name: "x", workingHoursId: 2, requestTypeIds: [], levels: [level] };
    const cases = [
      { method: "POST" as const, url: base, payload: { ...good, levels: [] } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [level, level, level] } },
      { method: "POST" as const, url: base, payload: { ...good, workingHoursId: "two" } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [{ ...level, decision: "first_reply" }] } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [{ ...level, timeLimitHours: -1 }] } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [{ ...level, timeLimitHours: 1.5 }] } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [{ ...level, approvers: [{ kind: "oql", text: "SELECT Person" }] }] } },
      { method: "POST" as const, url: base, payload: { ...good, levels: [{ ...level, approvers: [{ kind: "kept", ref: "x" }] }] } },
      {
        method: "PUT" as const,
        url: `${base}/1`,
        payload: { ...good, levels: [{ ...level, standIn: { who: [{ kind: "approver_manager" }], afterPercent: 150 } }] },
      },
      { method: "DELETE" as const, url: `${base}/abc` },
    ];
    for (const c of cases) {
      const response = await server.inject(c);
      assert.equal(response.statusCode, 400, `${c.method} ${c.url} ${JSON.stringify(c.payload ?? "")}`);
    }
    assert.equal(fake.calls.length, 0);
  });
});
