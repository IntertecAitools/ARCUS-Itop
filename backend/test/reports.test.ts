import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import {
  CsatService,
  nextRunAfter,
  renderReport,
  ReportBuilder,
  ReportSchedulesService,
  toCsv,
  weekStartOf,
  type ReportScheduleInput,
  type ReportTable,
} from "../src/modules/reports/index.js";
import { reportScheduleSchema } from "../src/modules/reports/reports.schemas.js";
import type { Mail, Mailer } from "../src/platform/auth/mailer.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

const TZ = "Europe/Paris";

class CaptureMailer implements Mailer {
  readonly sent: Mail[] = [];
  fail = new Set<string>();
  async send(mail: Mail): Promise<void> {
    if (this.fail.has(mail.to)) throw new Error("mailbox unavailable");
    this.sent.push(mail);
  }
}

/* ------------------------------------------------------------------------ *
 * Next-run computation
 * ------------------------------------------------------------------------ */

describe("next run", () => {
  const iso = (d: Date) => d.toISOString();

  it("daily: later today, else tomorrow, in the schedule's zone", () => {
    const rule = { frequency: "daily" as const, time: "08:00", timeZone: "Asia/Dubai" };
    // 03:00 UTC is 07:00 in Dubai: 08:00 Dubai (04:00 UTC) today.
    assert.equal(iso(nextRunAfter(rule, new Date("2026-12-04T03:00:00Z"))), "2026-12-04T04:00:00.000Z");
    // Exactly at the slot: the next one, never the same.
    assert.equal(iso(nextRunAfter(rule, new Date("2026-12-04T04:00:00Z"))), "2026-12-05T04:00:00.000Z");
  });

  it("daily: a zone behind UTC whose local day is still yesterday", () => {
    const rule = { frequency: "daily" as const, time: "20:00", timeZone: "America/New_York" };
    // 00:30 UTC on 5 Dec is 19:30 on 4 Dec in New York: 20:00 that evening.
    assert.equal(iso(nextRunAfter(rule, new Date("2026-12-05T00:30:00Z"))), "2026-12-05T01:00:00.000Z");
  });

  it("weekly: the named weekday at the time", () => {
    // 4 Dec 2026 is a Friday. Monday 08:00 Paris (winter, UTC+1) is 07:00 UTC on 7 Dec.
    const rule = { frequency: "weekly" as const, time: "08:00", dayOfWeek: 1, timeZone: TZ };
    assert.equal(iso(nextRunAfter(rule, new Date("2026-12-04T10:00:00Z"))), "2026-12-07T07:00:00.000Z");
  });

  it("weekly: keeps the wall time across a daylight-saving change", () => {
    // Paris moves to summer time on Sunday 29 March 2026.
    const rule = { frequency: "weekly" as const, time: "08:00", dayOfWeek: 1, timeZone: TZ };
    assert.equal(iso(nextRunAfter(rule, new Date("2026-03-24T12:00:00Z"))), "2026-03-30T06:00:00.000Z");
  });

  it("monthly: day 31 sends on the last day of shorter months", () => {
    const rule = { frequency: "monthly" as const, time: "09:30", dayOfMonth: 31, timeZone: "UTC" };
    assert.equal(iso(nextRunAfter(rule, new Date("2026-04-01T00:00:00Z"))), "2026-04-30T09:30:00.000Z");
    assert.equal(iso(nextRunAfter(rule, new Date("2027-02-01T00:00:00Z"))), "2027-02-28T09:30:00.000Z");
    assert.equal(iso(nextRunAfter(rule, new Date("2028-02-01T00:00:00Z"))), "2028-02-29T09:30:00.000Z");
    assert.equal(iso(nextRunAfter(rule, new Date("2026-04-30T09:30:00Z"))), "2026-05-31T09:30:00.000Z");
  });

  it("monthly: past this month's day moves to next month", () => {
    const rule = { frequency: "monthly" as const, time: "08:00", dayOfMonth: 1, timeZone: "Asia/Dubai" };
    assert.equal(iso(nextRunAfter(rule, new Date("2026-12-04T10:00:00Z"))), "2027-01-01T04:00:00.000Z");
  });

  it("weeks start on Monday", () => {
    assert.equal(weekStartOf("2026-12-04"), "2026-11-30");
    assert.equal(weekStartOf("2026-12-06"), "2026-11-30");
    assert.equal(weekStartOf("2026-11-30"), "2026-11-30");
  });
});

/* ------------------------------------------------------------------------ *
 * CSAT
 * ------------------------------------------------------------------------ */

interface Rated {
  id: number;
  score: string;
  comment?: string;
  closed: string;
  team?: string;
  agent?: string;
}

function csatItop(rows: Rated[]) {
  const fake = new FakeItopClient();
  fake.on("core/get", (params) => {
    const since = /close_date >= '([^']+)'/.exec(String(params["key"]))?.[1] ?? "";
    return getResponse(
      rows
        .filter((r) => r.closed >= since)
        .map((r) => ({
          class: "UserRequest",
          id: r.id,
          fields: {
            ref: `R-${String(r.id).padStart(6, "0")}`,
            title: `Request ${r.id}`,
            close_date: r.closed,
            user_satisfaction: r.score,
            user_comment: r.comment ?? "",
            team_id_friendlyname: r.team ?? "",
            agent_id_friendlyname: r.agent ?? "",
          },
        })),
    );
  });
  return fake;
}

/** 4 December 2026, 12:00 Paris. */
const NOW = Date.parse("2026-12-04T11:00:00Z");

describe("CSAT summary", () => {
  const rows: Rated[] = [
    { id: 1, score: "4", closed: "2026-12-03 10:00:00", team: "Service Desk", agent: "Ana", comment: "Quick and kind" },
    { id: 2, score: "3", closed: "2026-12-01 09:00:00", team: "Service Desk", agent: "Ana" },
    { id: 3, score: "2", closed: "2026-11-25 09:00:00", team: "Network", agent: "Bo", comment: "Took a week" },
    // The data model's default: a bare "1" nobody rated is not a response...
    { id: 4, score: "1", closed: "2026-11-26 09:00:00", team: "Network", agent: "Bo" },
    // ...unless the portal saw it rated, or it came with a comment.
    { id: 5, score: "1", closed: "2026-11-27 09:00:00", team: "Network", agent: "Bo" },
    { id: 6, score: "1", closed: "2026-11-28 09:00:00", team: "Network", comment: "Still broken" },
    // Before the window.
    { id: 7, score: "4", closed: "2026-10-01 09:00:00", team: "Network" },
  ];

  async function summary(days = 30) {
    const store = new MemoryDocStore();
    const csat = new CsatService(csatItop(rows).asClient(), TZ, store, () => NOW);
    await csat.markRated(5, "1");
    return csat.summary(days);
  }

  it("counts real responses, the average and the share satisfied", async () => {
    const s = await summary();
    assert.equal(s.since, "2026-11-05");
    assert.equal(s.responses, 5);
    assert.equal(s.average, 2.2); // (4+3+2+1+1)/5
    assert.equal(s.satisfied, 0.4);
    assert.deepEqual(
      s.distribution.map((d) => d.count),
      [2, 1, 1, 1],
    );
  });

  it("groups by team and agent, busiest first", async () => {
    const s = await summary();
    assert.deepEqual(
      s.byTeam.map((g) => [g.name, g.responses, g.average, g.satisfied]),
      [
        ["Network", 3, 1.33, 0],
        ["Service Desk", 2, 3.5, 1],
      ],
    );
    assert.deepEqual(
      s.byAgent.map((g) => g.name),
      ["Ana", "Bo"],
    );
  });

  it("trends by week with quiet weeks as zero, and lists comments newest first", async () => {
    const s = await summary();
    assert.equal(s.trend[0]!.weekStart, "2026-11-02");
    assert.equal(s.trend.at(-1)!.weekStart, "2026-11-30");
    assert.equal(s.trend.find((w) => w.weekStart === "2026-11-02")!.responses, 0);
    assert.equal(s.trend.find((w) => w.weekStart === "2026-11-30")!.average, 3.5);
    assert.deepEqual(
      s.recentComments.map((c) => c.ref),
      ["R-000001", "R-000006", "R-000003"],
    );
    assert.equal(s.recentComments[0]!.ratedAt, "2026-12-03T09:00:00.000Z");
  });

  it("no responses: nulls, not zeros", async () => {
    const csat = new CsatService(csatItop([]).asClient(), TZ, new MemoryDocStore(), () => NOW);
    const s = await csat.summary(7);
    assert.equal(s.responses, 0);
    assert.equal(s.average, null);
    assert.equal(s.satisfied, null);
  });
});

/* ------------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------------ */

describe("report rendering", () => {
  const table: ReportTable = {
    title: "Open backlog by team",
    period: "As of 2026-12-04 12:00 (Europe/Paris)",
    headline: [["Open tickets", "3"]],
    columns: ["Team", "Open"],
    rows: [
      ['Desk, "Tier 1"', "2"],
      ["=HYPERLINK(evil)", "1"],
      ["<script>", "0"],
    ],
  };

  it("CSV quotes commas and quotes and defuses formulas", () => {
    assert.equal(toCsv(table), 'Team,Open\r\n"Desk, ""Tier 1""",2\r\n\'=HYPERLINK(evil),1\r\n<script>,0\r\n');
  });

  it("HTML escapes values; subject carries the product and schedule name", () => {
    const r = renderReport(table, "Weekly backlog", "Servicedesk", true);
    assert.equal(r.subject, "Servicedesk: Weekly backlog");
    assert.ok(r.html.includes("&lt;script&gt;"));
    assert.ok(!r.html.includes("<script>"));
    assert.ok(r.html.includes("attached as a CSV"));
    assert.equal(r.filename, "open-backlog-by-team.csv");
  });

  it("the SLA & volume report counts per type over the rolling window", async () => {
    const fake = new FakeItopClient();
    fake.on("core/get", (params) => {
      const key = String(params["key"]);
      const n = key.includes("sla_ttr_passed") ? 1 : key.includes("status IN") ? 4 : key.includes("resolution_date") ? 6 : 10;
      return { code: 0, message: `Found: ${n}`, objects: {} };
    });
    const builder = new ReportBuilder(fake.asClient(), new CsatService(fake.asClient(), TZ, new MemoryDocStore()), TZ);
    const t = await builder.build("sla-volume", 7, new Date(NOW));
    assert.deepEqual(t.rows[0], ["Incidents", "10", "6", "4", "1", "90%"]);
    assert.deepEqual(t.headline[0], ["Raised", "20"]);
    assert.ok(fake.calls.some((c) => String(c.params["key"]).includes("start_date >= '2026-11-27 12:00:00'")));
  });
});

/* ------------------------------------------------------------------------ *
 * Schedules and the sender
 * ------------------------------------------------------------------------ */

const input: ReportScheduleInput = {
  name: "Weekly backlog",
  report: "open-backlog",
  frequency: "weekly",
  time: "08:00",
  dayOfWeek: 1,
  recipients: ["Lead@Example.com", "lead@example.com", "ops@example.com"],
  attachCsv: true,
  enabled: true,
};

function backlogItop() {
  const fake = new FakeItopClient();
  fake.on("core/get", (params) =>
    getResponse(
      params["class"] === "Incident"
        ? [{ class: "Incident", id: 1, fields: { team_id_friendlyname: "Network", priority: "1", start_date: "2026-12-01 09:00:00" } }]
        : [],
    ),
  );
  return fake;
}

function schedules(clock: { now: number }, mailer?: Mailer, fake = backlogItop()) {
  const store = new MemoryDocStore();
  const csat = new CsatService(fake.asClient(), TZ, store);
  const service = new ReportSchedulesService(store, new ReportBuilder(fake.asClient(), csat, TZ), async () => [{ key: "" }], {
    defaultTimeZone: TZ,
    intervalMs: 60_000,
    productName: "Servicedesk",
    ...(mailer ? { mailer } : {}),
    now: () => clock.now,
  });
  return { service, store, fake };
}

describe("report schedules", () => {
  it("creates with the next send worked out and recipients de-duplicated", async () => {
    const clock = { now: NOW };
    const { service } = schedules(clock, new CaptureMailer());
    const s = await service.create(input);
    assert.equal(s.timeZone, TZ);
    assert.deepEqual(s.recipients, ["lead@example.com", "ops@example.com"]);
    assert.equal(s.nextRunAt, "2026-12-07T07:00:00.000Z");
    assert.equal((await service.list()).items.length, 1);
  });

  it("sends when due, once, with the CSV attached, then waits for the next slot", async () => {
    const clock = { now: NOW };
    const mailer = new CaptureMailer();
    const { service } = schedules(clock, mailer);
    const s = await service.create(input);

    await service.runDue();
    assert.equal(mailer.sent.length, 0, "not due yet");

    clock.now = Date.parse("2026-12-07T07:00:30Z");
    await Promise.all([service.runDue(), service.runDue()]);
    await service.runDue();
    assert.equal(mailer.sent.length, 2, "one email per recipient, once");
    const mail = mailer.sent[0]!;
    assert.equal(mail.subject, "Servicedesk: Weekly backlog");
    assert.equal(mail.attachments?.[0]?.filename, "open-backlog-by-team.csv");
    assert.ok(mail.attachments?.[0]?.content.includes("Network,1,1,0,0,0,"));

    const after1 = await service.get(s.id);
    assert.equal(after1.nextRunAt, "2026-12-14T07:00:00.000Z");
    assert.equal(after1.lastResult?.ok, true);
    assert.equal(after1.lastResult?.trigger, "scheduled");

    // A server down for three weeks sends once, then resumes.
    clock.now = Date.parse("2027-01-06T12:00:00Z");
    await service.runDue();
    await service.runDue();
    assert.equal(mailer.sent.length, 4);
    assert.equal((await service.get(s.id)).nextRunAt, "2027-01-11T07:00:00.000Z");
  });

  it("a slot claimed by an earlier check is not sent again after a restart", async () => {
    const clock = { now: Date.parse("2026-12-07T07:00:30Z") };
    const mailer = new CaptureMailer();
    const first = schedules(clock, mailer);
    await first.service.create({ ...input, recipients: ["ops@example.com"] });
    clock.now = Date.parse("2026-12-07T07:05:00Z");
    // The schedule was created after 07:00, so its first slot is next week.
    await first.service.runDue();
    assert.equal(mailer.sent.length, 0);

    // A second instance over the same store, as after a restart, past a slot the first sent.
    clock.now = Date.parse("2026-12-14T07:01:00Z");
    await first.service.runDue();
    const second = new ReportSchedulesService(
      first.store,
      new ReportBuilder(first.fake.asClient(), new CsatService(first.fake.asClient(), TZ, first.store), TZ),
      async () => [{ key: "" }],
      { defaultTimeZone: TZ, intervalMs: 60_000, productName: "Servicedesk", mailer, now: () => clock.now },
    );
    await second.runDue();
    assert.equal(mailer.sent.length, 1);
  });

  it("disabled schedules never send; failures are recorded", async () => {
    const clock = { now: NOW };
    const mailer = new CaptureMailer();
    mailer.fail.add("ops@example.com");
    const { service } = schedules(clock, mailer);
    const off = await service.create({ ...input, enabled: false });
    assert.equal(off.nextRunAt, "");
    const on = await service.create({ ...input, name: "Daily", frequency: "daily", time: "13:00" });
    clock.now = Date.parse("2026-12-04T12:30:00Z");
    await service.runDue();
    assert.equal(mailer.sent.length, 1);
    const result = (await service.get(on.id)).lastResult!;
    assert.equal(result.ok, false);
    assert.match(result.error!, /ops@example.com: mailbox unavailable/);
    assert.equal((await service.get(off.id)).lastResult, undefined);
  });

  it("send now goes at once and leaves the slots alone", async () => {
    const clock = { now: NOW };
    const mailer = new CaptureMailer();
    const { service } = schedules(clock, mailer);
    const s = await service.create({ ...input, attachCsv: false });
    const sent = await service.sendNow(s.id);
    assert.equal(mailer.sent.length, 2);
    assert.equal(mailer.sent[0]!.attachments, undefined);
    assert.equal(sent.lastResult?.trigger, "manual");
    assert.equal(sent.nextRunAt, s.nextRunAt);
  });

  it("without a mail server: the sender does not start and send now refuses", async () => {
    const { service } = schedules({ now: NOW });
    const s = await service.create(input);
    assert.equal((await service.list()).schedulerRunning, false);
    await assert.rejects(service.sendNow(s.id), /No mail server/);
  });

  it("validation: frequency needs its day, times are HH:MM, recipients are addresses", () => {
    assert.equal(reportScheduleSchema.safeParse(input).success, true);
    assert.equal(reportScheduleSchema.safeParse({ ...input, dayOfWeek: undefined }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, frequency: "monthly" }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, time: "8:00" }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, time: "24:00" }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, recipients: ["nope"] }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, recipients: [] }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, report: "custom" }).success, false);
    assert.equal(reportScheduleSchema.safeParse({ ...input, extra: 1 }).success, false);
  });
});

/* ------------------------------------------------------------------------ *
 * Routes
 * ------------------------------------------------------------------------ */

describe("report routes", () => {
  function app(fake: FakeItopClient, mailer?: Mailer) {
    const cmdb = sampleSchema();
    const built = buildApp(testConfig(), {
      client: fake.asClient(),
      schema: cmdb,
      navigation: sampleNavigation(cmdb),
      dashboards: sampleDashboards(fake.asClient(), cmdb),
      ...(mailer ? { mailer } : {}),
    });
    after(async () => {
      await built.app.close();
    });
    return built.app;
  }

  it("GET /api/dashboard/csat validates days and answers the summary", async () => {
    const server = app(csatItop([{ id: 1, score: "4", closed: "2099-01-01 00:00:00", comment: "great" }]));
    const ok = await server.inject({ method: "GET", url: "/api/dashboard/csat?days=30" });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().days, 30);
    assert.equal(ok.json().responses, 1);
    assert.equal((await server.inject({ method: "GET", url: "/api/dashboard/csat?days=3" })).statusCode, 400);
    assert.equal((await server.inject({ method: "GET", url: "/api/dashboard/csat?days=abc" })).statusCode, 400);
  });

  it("CRUD, send now and validation under /api/admin/report-schedules", async () => {
    const mailer = new CaptureMailer();
    const server = app(backlogItop(), mailer);
    const empty = await server.inject({ method: "GET", url: "/api/admin/report-schedules" });
    assert.equal(empty.statusCode, 200);
    assert.deepEqual(empty.json().items, []);
    assert.equal(empty.json().mailConfigured, true);
    assert.equal(empty.json().schedulerRunning, false, "REPORT_SCHEDULES absent in tests");
    assert.equal(empty.json().reports.length, 3);

    const bad = await server.inject({ method: "POST", url: "/api/admin/report-schedules", payload: { ...input, time: "25:00" } });
    assert.equal(bad.statusCode, 400);
    const badZone = await server.inject({ method: "POST", url: "/api/admin/report-schedules", payload: { ...input, timeZone: "Mars/Olympus" } });
    assert.equal(badZone.statusCode, 400);

    const created = await server.inject({ method: "POST", url: "/api/admin/report-schedules", payload: input });
    assert.equal(created.statusCode, 201);
    const id = created.json().id as string;

    const updated = await server.inject({
      method: "PUT",
      url: `/api/admin/report-schedules/${id}`,
      payload: { ...input, name: "Monthly backlog", frequency: "monthly", dayOfMonth: 31 },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().name, "Monthly backlog");
    assert.equal(updated.json().dayOfWeek, undefined);

    const sent = await server.inject({ method: "POST", url: `/api/admin/report-schedules/${id}/send` });
    assert.equal(sent.statusCode, 200);
    assert.equal(sent.json().lastResult.ok, true);
    assert.equal(mailer.sent.length, 2);

    assert.equal((await server.inject({ method: "DELETE", url: `/api/admin/report-schedules/${id}` })).statusCode, 204);
    assert.equal((await server.inject({ method: "GET", url: `/api/admin/report-schedules/${id}` })).statusCode, 404);
    assert.equal((await server.inject({ method: "GET", url: "/api/admin/report-schedules/not-a-uuid" })).statusCode, 400);
  });
});
