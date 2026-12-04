import assert from "node:assert/strict";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { percentile, SloRecorder, summaryLines } from "../src/platform/slo/slo.recorder.js";
import { buildStatusView, StatusService, statusFileSchema, type StatusFile } from "../src/platform/status/status.service.js";
import { FakeItopClient, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

describe("SloRecorder", () => {
  it("counts /api/ requests, 5xx and response times per complete minute", () => {
    let now = Date.UTC(2026, 11, 4, 10, 0, 5);
    const slo = new SloRecorder(() => now);
    for (let i = 0; i < 90; i++) slo.record("/api/tickets", 200, 80);
    for (let i = 0; i < 8; i++) slo.record("/api/tickets/:id", 200, 1_500);
    slo.record("/api/tickets", 502, 4_000);
    slo.record("/api/tickets", 503, 20);
    slo.record("/health/upstream", 503, 10); // not counted
    slo.record(undefined, 404, 1); // no route: not counted
    slo.record("/api/objects/:class/export", 200, 120_000); // counted, not timed

    // The current minute is not summarised yet.
    assert.equal(slo.summary(1).requests, 0);
    now += 60_000;
    const s = slo.summary(1);
    assert.equal(s.requests, 101);
    assert.equal(s.errors5xx, 2);
    assert.equal(s.timed, 100);
    assert.ok(Math.abs(s.successRatio - 99 / 101) < 1e-9);
    assert.equal(s.within1s, 0.91);
    assert.equal(s.within3s, 0.99);
    assert.ok(s.p50Ms > 0 && s.p50Ms <= 100);
    assert.ok(s.p95Ms > 1_000 && s.p95Ms <= 2_000);
    assert.ok(s.p99Ms > 1_000 && s.p99Ms <= 2_000);
  });

  it("forgets minutes older than an hour, and reports a quiet minute as all good", () => {
    let now = Date.UTC(2026, 11, 4, 10, 0, 0);
    const slo = new SloRecorder(() => now);
    slo.record("/api/x", 500, 10);
    now += 61 * 60_000;
    slo.record("/api/x", 200, 10);
    now += 60_000;
    assert.equal(slo.summary(60).requests, 1);
    const quiet = new SloRecorder(() => now).summary(5);
    assert.deepEqual(
      [quiet.requests, quiet.successRatio, quiet.within1s, quiet.p95Ms],
      [0, 1, 1, 0],
    );
  });

  it("interpolates percentiles inside a bucket; the open bucket reports its lower bound", () => {
    // 10 requests, all in the 100-250 ms bucket.
    const h = [0, 10, 0, 0, 0, 0, 0, 0, 0, 0];
    assert.equal(percentile(h, 10, 0.5), 175);
    assert.equal(percentile([0, 0, 0, 0, 0, 0, 0, 0, 0, 4], 4, 0.99), 30_000);
  });

  it("prints name value lines for the shell job", () => {
    const now = Date.UTC(2026, 11, 4, 10, 0, 0);
    const lines = summaryLines(new SloRecorder(() => now).summary(1));
    assert.match(lines, /^minutes 1\nrequests 0\nerrors5xx 0\nsuccessRatio 1\n/);
  });
});

const NOW = Date.parse("2026-12-04T12:00:00Z");

const file: StatusFile = statusFileSchema.parse({
  components: ["Service desk", "Self-service portal", "Email intake"],
  incidents: [
    {
      id: "inc-1",
      title: "Email intake delayed",
      impact: "minor",
      components: ["Email intake"],
      updates: [
        { at: "2026-12-04T10:00:00Z", state: "investigating", message: "Emails arrive late." },
        { at: "2026-12-04T11:00:00Z", state: "identified", message: "Mail provider issue." },
      ],
    },
    {
      id: "inc-2",
      title: "Portal slow for Acme",
      impact: "major",
      components: ["Self-service portal"],
      tenants: ["acme"],
      updates: [{ at: "2026-12-04T11:30:00Z", state: "investigating", message: "Looking into it." }],
    },
    {
      id: "inc-old",
      title: "Sign-in failures",
      impact: "critical",
      updates: [
        { at: "2026-11-30T08:00:00Z", state: "investigating", message: "x" },
        { at: "2026-11-30T09:00:00Z", state: "resolved", message: "Fixed." },
      ],
    },
    {
      id: "inc-ancient",
      title: "Long ago",
      impact: "minor",
      updates: [{ at: "2026-10-01T09:00:00Z", state: "resolved", message: "Fixed." }],
    },
  ],
  maintenance: [
    { id: "m-now", title: "Database upgrade", start: "2026-12-04T11:00:00Z", end: "2026-12-04T13:00:00Z", components: ["Service desk"] },
    { id: "m-next", title: "OS patching", start: "2026-12-10T22:00:00Z", end: "2026-12-11T00:00:00Z" },
    { id: "m-far", title: "Far away", start: "2027-03-01T22:00:00Z", end: "2027-03-02T00:00:00Z" },
    { id: "m-off", title: "Cancelled", start: "2026-12-05T22:00:00Z", end: "2026-12-06T00:00:00Z", cancelled: true },
  ],
});

describe("status page view", () => {
  it("shows active incidents, maintenance and recent history for everyone", () => {
    const v = buildStatusView(file, NOW, undefined);
    assert.deepEqual(v.activeIncidents.map((i) => [i.id, i.state]), [["inc-1", "identified"]]);
    assert.equal(v.activeIncidents[0]!.startedAt, "2026-12-04T10:00:00Z");
    assert.equal(v.activeIncidents[0]!.updates[0]!.state, "identified", "newest update first");
    assert.deepEqual(v.recentIncidents.map((i) => i.id), ["inc-old"]);
    assert.deepEqual(v.maintenanceNow.map((m) => m.id), ["m-now"]);
    assert.deepEqual(v.upcomingMaintenance.map((m) => m.id), ["m-next"]);
    assert.deepEqual(v.components, [
      { name: "Service desk", status: "maintenance" },
      { name: "Self-service portal", status: "operational" },
      { name: "Email intake", status: "degraded" },
    ]);
    assert.equal(v.overall, "degraded");
  });

  it("shows a tenant its own incidents too, never another tenant's", () => {
    const acme = buildStatusView(file, NOW, "acme");
    assert.deepEqual(acme.activeIncidents.map((i) => i.id), ["inc-1", "inc-2"]);
    assert.equal(acme.overall, "partial_outage");
    assert.deepEqual(buildStatusView(file, NOW, "globex").activeIncidents.map((i) => i.id), ["inc-1"]);
  });

  it("never carries availability figures", () => {
    const json = JSON.stringify(buildStatusView(file, NOW, "acme"));
    assert.doesNotMatch(json, /availability|uptime|percent|%|sla/i);
  });

  it("says all is well with no file", async () => {
    const v = await new StatusService(join(tmpdir(), "no-such-status.json"), () => NOW).view(undefined);
    assert.equal(v.overall, "operational");
    assert.deepEqual([v.activeIncidents, v.upcomingMaintenance, v.components], [[], [], []]);
  });

  it("rejects a broken file and keeps the last good one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "status-"));
    const path = join(dir, "status.json");
    writeFileSync(path, JSON.stringify({ incidents: [file.incidents[0]] }));
    const warnings: string[] = [];
    const service = new StatusService(path, () => NOW, { warn: (_o, m) => warnings.push(m) });
    assert.equal((await service.view(undefined)).activeIncidents.length, 1);
    writeFileSync(path, "{ not json");
    utimesSync(path, new Date(), new Date(Date.now() + 5_000));
    assert.equal((await service.view(undefined)).activeIncidents.length, 1);
    assert.equal(warnings.length, 1);
  });

  it("validates the file: ids unique, maintenance ends after it starts, states known", () => {
    const bad = (value: unknown) => statusFileSchema.safeParse(value).success;
    assert.equal(bad({ maintenance: [{ id: "a", title: "t", start: "2026-12-05T10:00:00Z", end: "2026-12-05T09:00:00Z" }] }), false);
    assert.equal(
      bad({
        incidents: [{ id: "a", title: "t", impact: "minor", updates: [{ at: "2026-12-05T10:00:00Z", state: "investigating", message: "m" }] }],
        maintenance: [{ id: "a", title: "t", start: "2026-12-05T10:00:00Z", end: "2026-12-05T11:00:00Z" }],
      }),
      false,
    );
    assert.equal(bad({ incidents: [{ id: "a", title: "t", impact: "minor", updates: [{ at: "x", state: "investigating", message: "m" }] }] }), false);
    assert.equal(bad({ incidents: [{ id: "a", title: "t", impact: "minor", updates: [{ at: "2026-12-05T10:00:00Z", state: "fixed", message: "m" }] }] }), false);
    assert.equal(bad({}), true);
  });
});

describe("routes, with sign-in required", () => {
  it("serve the status page and the SLO figures without a session, and count API requests", async () => {
    const dir = mkdtempSync(join(tmpdir(), "status-route-"));
    const path = join(dir, "status.json");
    writeFileSync(path, JSON.stringify({ components: ["Service desk"], incidents: [file.incidents[0]] }));
    const fake = new FakeItopClient().on("list_operations", { code: 0, message: "Operations: 7", operations: [] });
    const schema = sampleSchema();
    const { app, services } = buildApp(
      {
        ...testConfig({
          auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
        }),
        statusFile: path,
      },
      { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema) },
    );
    try {
      const status = await app.inject({ method: "GET", url: "/api/status" });
      assert.equal(status.statusCode, 200);
      assert.equal(status.headers["cache-control"], "private, max-age=30");
      assert.deepEqual(status.json().activeIncidents.map((i: { id: string }) => i.id), ["inc-1"]);

      // Signed out: refused, but counted.
      assert.equal((await app.inject({ method: "GET", url: "/api/objects/Server" })).statusCode, 401);
      assert.equal(services.siem, undefined, "SIEM export off unless configured");

      const slo = await app.inject({ method: "GET", url: "/health/slo?minutes=5&format=lines" });
      assert.equal(slo.statusCode, 200);
      assert.match(slo.body, /^minutes 5\nrequests \d+\n/);
      const json = (await app.inject({ method: "GET", url: "/health/slo" })).json();
      assert.equal(json.minutes, 1);
      // The two /api/ requests above are in the recorder (health checks are not).
      const counted = services.slo.summary(1);
      const current = (services.slo as unknown as { buckets: Array<{ requests: number; errors: number }> }).buckets.at(-1)!;
      assert.equal(current.requests + counted.requests, 2);
    } finally {
      await app.close();
    }
  });
});
