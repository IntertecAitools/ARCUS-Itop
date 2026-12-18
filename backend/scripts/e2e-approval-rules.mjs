// End-to-end check of the Approval rules screen's API, against a running BFF
// and its iTop (with Combodo's approval extensions). Nothing is mocked:
//
//   an administrator makes a two-level rule on the screen's API
//     (level 1: the requester's manager, 24 working hours, the approver's
//      manager as stand-in; level 2: a team's team leads, everyone must approve)
//     and sets it on a request type
//   -> it reads back as it was saved, and iTop holds the queries the screen wrote
//   -> an end user raises a request of that type; it waits for approval
//   -> their manager (staff) sees it on the Approvals page and approves
//   -> the team lead (an end user) sees it and approves; the request is approved
//   -> taking the request type off the rule: the next request needs no approval
//   -> deleting the rule
//
//   node scripts/e2e-approval-rules.mjs
//
// Needs: the BFF (E2E_BFF_URL, default http://127.0.0.1:4100/api, with
// MFA_REQUIRED=off) on an iTop with the extension, and a ContactType called
// "Team leader" there. The administrator is ITOP_USER / ITOP_PASSWORD from
// backend/.env; it also makes the fixtures the platform has no screen for
// (a person's manager, a team member's role). Accounts e2e.rules.requester,
// e2e.rules.lead (end users) and e2e.rules.manager (staff), the team
// "E2E approval rules team" and the request type "E2E approval rules screen"
// are created once and kept; the rule is deleted at the end.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const BFF = process.env.E2E_BFF_URL ?? "http://127.0.0.1:4100/api";
const RULE_NAME = "E2E approval rules screen";
const TEAM_NAME = "E2E approval rules team";
const SUBCATEGORY_NAME = "E2E approval rules screen";

const env = Object.fromEntries(
  readFileSync(new URL("../.env", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, k, v]) => [k, v.replace(/^"(.*)"$/, "$1")]),
);
const ITOP = process.env.ITOP_BASE_URL ?? env.ITOP_BASE_URL;
const ADMIN = { login: process.env.ITOP_USER ?? env.ITOP_USER, password: process.env.ITOP_PASSWORD ?? env.ITOP_PASSWORD };
const STAMP = new Date().toISOString().replace(/\D/g, "").slice(2, 12);

let passed = 0;
let failed = 0;
async function step(name, run) {
  const started = Date.now();
  try {
    const detail = await run();
    passed += 1;
    console.log(`  PASS  ${name}${detail ? ` -- ${detail}` : ""} (${Date.now() - started}ms)`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL  ${name}\n          ${error.message}`);
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(1);
  }
}
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function eventually(what, fn, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await sleep(2_000);
  }
}

/** A BFF session (cookie jar of one). */
class Session {
  cookie = "";
  async call(method, path, body, { expect } = {}) {
    const response = await fetch(`${BFF}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = await response.text();
    const json = text ? JSON.parse(text) : null;
    if (expect !== undefined) {
      check(response.status === expect, `${method} ${path}: expected ${expect}, got ${response.status} ${text.slice(0, 200)}`);
      return json;
    }
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`);
    return json;
  }
  static async signIn(login, password) {
    const s = new Session();
    s.user = (await s.call("POST", "/auth/login", { login, password })).user;
    return s;
  }
}

/** iTop's REST API, as the administrator: fixtures, and checking what the screen wrote. */
async function itop(operation, params) {
  const body = new URLSearchParams({
    version: "1.4",
    auth_user: ADMIN.login,
    auth_pwd: ADMIN.password,
    json_data: JSON.stringify({ operation, comment: "e2e-approval-rules fixture", ...params }),
  });
  const result = await (await fetch(`${ITOP}/webservices/rest.php`, { method: "POST", body })).json();
  if (result.code !== 0) throw new Error(`iTop ${operation} ${params.class}: ${result.message}`);
  return Object.values(result.objects ?? {});
}
async function upsert(cls, oql, fields) {
  const [found] = await itop("core/get", { class: cls, key: oql, output_fields: "id", limit: 1 });
  const [row] = found
    ? await itop("core/update", { class: cls, key: found.key, fields, output_fields: "id" })
    : await itop("core/create", { class: cls, fields, output_fields: "id" });
  return Number(row.key);
}

/* ------------------------------------------------------------------------ */

console.log(`Approval rules e2e against ${BFF} (iTop ${ITOP}), stamp ${STAMP}`);
const admin = await Session.signIn(ADMIN.login, ADMIN.password);
const orgId = admin.user.orgId;
const people = {};

await step("accounts: requester and team lead (end users), the requester's manager (staff)", async () => {
  const { profiles } = await admin.call("GET", "/admin/profiles");
  const profile = (name) => profiles.find((p) => p.name === name)?.id;
  const wanted = [
    ["requester", "e2e.rules.requester", "Rita", "Requester", "Portal user"],
    ["lead", "e2e.rules.lead", "Leo", "Lead", "Portal user"],
    ["manager", "e2e.rules.manager", "Mona", "Manager", "Support Agent"],
  ];
  for (const [key, login, first, last, profileName] of wanted) {
    const password = `E2e-${randomBytes(12).toString("base64url")}-9a`;
    const { items } = await admin.call("GET", `/admin/users?q=${encodeURIComponent(login)}`);
    const user = items.find((u) => u.login === login);
    if (user) {
      if (user.status !== "enabled") await admin.call("PATCH", `/admin/users/${user.id}`, { status: "enabled" });
      await admin.call("POST", `/admin/users/${user.id}/password`, { password });
    } else {
      await admin.call("POST", "/admin/users", {
        type: "local",
        login,
        password,
        contact: { firstName: first, lastName: last, email: `${login}@example.test`, orgId },
        profileIds: [profile(profileName)],
      });
    }
    const session = await Session.signIn(login, password);
    people[key] = { login, contactId: session.user.contactId, session };
  }
  return Object.entries(people).map(([k, p]) => `${k}=${p.login}#${p.contactId}`).join(", ");
});

let teamId;
let subcategoryId;
let serviceId;
await step("fixtures: the requester's manager, a team with a team leader, a request type without a rule", async () => {
  await itop("core/update", {
    class: "Person",
    key: people.requester.contactId,
    fields: { manager_id: people.manager.contactId },
    output_fields: "id",
  });
  const [role] = await itop("core/get", { class: "ContactType", key: "SELECT ContactType WHERE name = 'Team leader'", output_fields: "id" });
  check(role, 'This iTop has no ContactType "Team leader".');
  teamId = await upsert("Team", `SELECT Team WHERE name = '${TEAM_NAME}'`, { name: TEAM_NAME, org_id: orgId, status: "active" });
  await upsert(
    "lnkPersonToTeam",
    `SELECT lnkPersonToTeam WHERE team_id = ${teamId} AND person_id = ${people.lead.contactId}`,
    { team_id: teamId, person_id: people.lead.contactId, role_id: Number(role.key) },
  );
  // A plain member: "team leads" must not ask them.
  await upsert(
    "lnkPersonToTeam",
    `SELECT lnkPersonToTeam WHERE team_id = ${teamId} AND person_id = ${people.requester.contactId}`,
    { team_id: teamId, person_id: people.requester.contactId, role_id: 0 },
  );
  const { services } = await people.requester.session.call("GET", "/portal/catalog");
  check(services.length > 0, "The requester's portal catalogue is empty; give their organisation a customer contract.");
  serviceId = services[0].id;
  subcategoryId = await upsert("ServiceSubcategory", `SELECT ServiceSubcategory WHERE name = '${SUBCATEGORY_NAME}'`, {
    name: SUBCATEGORY_NAME,
    service_id: serviceId,
    request_type: "service_request",
    status: "production",
    approvalrule_id: 0,
  });
  return `team #${teamId}, request type #${subcategoryId} under "${services[0].name}"`;
});

let options;
await step("the editor's choices: the request type, working hours, the team, the Team leader role, no mail", async () => {
  for (const r of (await admin.call("GET", "/admin/approvals/rules")).rules.filter((x) => x.name === RULE_NAME)) {
    await admin.call("DELETE", `/admin/approvals/rules/${r.id}`, undefined, { expect: 204 });
  }
  options = await admin.call("GET", "/admin/approvals/rule-options");
  const type = options.requestTypes.find((t) => t.id === subcategoryId);
  check(type && type.rule === null, `request type: ${JSON.stringify(type)}`);
  check(options.workingHours.length > 0, "no working hours");
  check(options.teams.some((t) => t.id === teamId), "the team is not offered");
  check(options.teamLeadRole === true, "teamLeadRole is false");
  check(options.mailConfigured === false, "mailConfigured is true on a BFF without a sender");
  return `${options.requestTypes.length} request types, ${options.workingHours.length} working hours, ${options.teams.length} teams`;
});

let rule;
await step("an existing rule made in iTop reads as people", async () => {
  const { rules } = await admin.call("GET", "/admin/approvals/rules");
  return rules.map((r) => `${r.name}: ${r.levels.map((l) => l.approvers.map((a) => a.kind).join("+")).join(" / ")}`).join("; ") || "none";
});

await step("create a two-level rule on the request type", async () => {
  const hours = options.workingHours.find((w) => /24/.test(w.name)) ?? options.workingHours[0];
  rule = await admin.call(
    "POST",
    "/admin/approvals/rules",
    {
      name: RULE_NAME,
      description: `Made by e2e-approval-rules ${STAMP}.`,
      workingHoursId: hours.id,
      requestTypeIds: [subcategoryId],
      levels: [
        {
          approvers: [{ kind: "manager" }],
          decision: "first_answer",
          timeLimitHours: 24,
          onTimeout: "reject",
          standIn: { who: [{ kind: "approver_manager" }], afterPercent: 50 },
        },
        { approvers: [{ kind: "team_leads", teamIds: [teamId] }], decision: "all_approve", timeLimitHours: 0, onTimeout: "reject" },
      ],
    },
    { expect: 201 },
  );
  return `rule #${rule.id}, working hours "${hours.name}"`;
});

await step("it reads back as it was saved, and iTop holds the screen's queries", async () => {
  const read = await admin.call("GET", `/admin/approvals/rules/${rule.id}`);
  check(read.levels.length === 2, `${read.levels.length} levels`);
  check(JSON.stringify(read.levels[0].approvers) === JSON.stringify([{ kind: "manager" }]), JSON.stringify(read.levels[0].approvers));
  check(read.levels[0].timeLimitHours === 24 && read.levels[0].onTimeout === "reject", JSON.stringify(read.levels[0]));
  check(JSON.stringify(read.levels[0].standIn) === JSON.stringify({ who: [{ kind: "approver_manager" }], afterPercent: 50 }), JSON.stringify(read.levels[0].standIn));
  check(
    JSON.stringify(read.levels[1].approvers) === JSON.stringify([{ kind: "team_leads", teams: [{ id: teamId, name: TEAM_NAME }] }]),
    JSON.stringify(read.levels[1].approvers),
  );
  check(read.levels[1].decision === "all_approve", read.levels[1].decision);
  check(read.requestTypes.some((t) => t.id === subcategoryId), "the request type is not on the rule");
  const [raw] = await itop("core/get", { class: "ApprovalRule", key: rule.id, output_fields: "level1_rule,level1_exit_condition,level2_exit_condition,level1_substitute_timeout" });
  check(/:this->caller_id/.test(raw.fields.level1_rule), raw.fields.level1_rule);
  check(raw.fields.level2_exit_condition === "first_reject", raw.fields.level2_exit_condition);
  const [sub] = await itop("core/get", { class: "ServiceSubcategory", key: subcategoryId, output_fields: "approvalrule_id" });
  check(Number(sub.fields.approvalrule_id) === rule.id, `subcategory's rule is ${sub.fields.approvalrule_id}`);
  return `level 1 "${raw.fields.level1_exit_condition}", stand-in after ${raw.fields.level1_substitute_timeout}%`;
});

async function raise(title) {
  return people.requester.session.call("POST", "/portal/requests", {
    title,
    description: `Raised by e2e-approval-rules ${STAMP}.`,
    serviceId,
    subcategoryId,
  });
}
async function approvalFor(session, ref) {
  const { items } = await session.call("GET", "/me/approvals?state=pending");
  return items.find((a) => a.request.ref === ref);
}

let request;
await step("the requester raises a request of that type; it waits for approval", async () => {
  request = await raise(`E2E ${STAMP} approval rules screen`);
  const detail = await people.requester.session.call("GET", `/portal/requests/${request.id}`);
  check(detail.status === "awaiting_approval", `status is ${detail.status}`);
  return `${detail.ref} is ${detail.status}`;
});

await step("level 1: the requester's manager sees it on the Approvals page and approves", async () => {
  const pending = await eventually("the manager's approval", () => approvalFor(people.manager.session, request.ref));
  check(pending.levels === 2 && pending.level === 1, `level ${pending.level} of ${pending.levels}`);
  check(!(await approvalFor(people.lead.session, request.ref)), "the team lead is asked before level 1 is decided");
  const after = await people.manager.session.call("POST", `/me/approvals/${pending.id}/approve`, { comment: "Fine by me." });
  check(after.level === 2, `now at level ${after.level}`);
  return `approval #${pending.id}`;
});

await step("level 2: the team lead (not the plain member) sees it and approves; the request is approved", async () => {
  const pending = await eventually("the team lead's approval", () => approvalFor(people.lead.session, request.ref));
  const detail = await people.lead.session.call("GET", `/me/approvals/${pending.id}`);
  const askedAtLevel2 = detail.steps[1].approvers.map((a) => a.name);
  check(askedAtLevel2.length === 1, `level 2 asks ${askedAtLevel2.join(", ")}`);
  const after = await people.lead.session.call("POST", `/me/approvals/${pending.id}/approve`, {});
  check(after.status === "approved", `approval is ${after.status}`);
  const shown = await people.requester.session.call("GET", `/portal/requests/${request.id}`);
  check(shown.status !== "awaiting_approval" && shown.status !== "rejected", `request is ${shown.status}`);
  return `level 2 asked ${askedAtLevel2.join(", ")}; request is ${shown.status}`;
});

await step("taking the request type off the rule: the next request needs no approval", async () => {
  const read = await admin.call("GET", `/admin/approvals/rules/${rule.id}`);
  const levels = read.levels.map((l) => ({
    approvers: l.approvers.map((a) =>
      a.kind === "team_leads" ? { kind: "team_leads", teamIds: a.teams.map((t) => t.id) } : a,
    ),
    decision: l.decision,
    timeLimitHours: l.timeLimitHours,
    onTimeout: l.onTimeout,
    standIn: l.standIn,
  }));
  const updated = await admin.call("PUT", `/admin/approvals/rules/${rule.id}`, {
    name: read.name,
    description: read.description,
    workingHoursId: read.workingHours.id,
    requestTypeIds: [],
    levels,
  });
  check(updated.requestTypes.length === 0, "the request type is still on the rule");
  const after = await admin.call("GET", "/admin/approvals/rule-options");
  check(after.requestTypes.find((t) => t.id === subcategoryId).rule === null, "the request type still names the rule");
  const next = await raise(`E2E ${STAMP} no approval needed`);
  const detail = await people.requester.session.call("GET", `/portal/requests/${next.id}`);
  check(detail.status !== "awaiting_approval", `status is ${detail.status}`);
  return `${detail.ref} is ${detail.status}`;
});

await step("deleting the rule", async () => {
  await admin.call("DELETE", `/admin/approvals/rules/${rule.id}`, undefined, { expect: 204 });
  await admin.call("GET", `/admin/approvals/rules/${rule.id}`, undefined, { expect: 404 });
  return `rule #${rule.id} gone`;
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
