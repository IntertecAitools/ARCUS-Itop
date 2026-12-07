import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { backupAgeHours, collect, loadSettings, send, sign } from "./site-sender.mjs";
import { createReceiver, eventsFor, verify } from "./receiver.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "site-sender-"));

/** A stand-in application server: answers the three health routes. */
function arcus({ app = 200, engine = 200, slo = { requests: 200, errors5xx: 0, p95Ms: 180 } } = {}) {
  return async (url) => {
    const path = new URL(url).pathname;
    if (path === "/health") return Response.json({ status: "ok", uptimeSeconds: 99 }, { status: app });
    if (path === "/health/upstream") return Response.json({ status: engine === 200 ? "ok" : "unreachable", latencyMs: 12 }, { status: engine });
    if (path === "/health/slo") return Response.json(slo);
    return new Response("", { status: 404 });
  };
}

const settings = (extra = {}) => ({ siteId: "acme-prod", url: "https://ops.example/intake", key: "k3y", arcusUrl: "http://localhost:4000", backupDir: "", capacityPaths: ["/"], spoolDir: join(tmp(), "spool"), enabled: true, ...extra });
const quiet = { disks: [{ path: "/", usedPercent: 40, freeGb: 100 }], memory: { usedPercent: 50 }, load: 0.2 };

describe("site sender (OPS-09)", () => {
  it("a healthy site reports ok with its figures, and nothing personal", async () => {
    const r = await collect(settings(), { fetch: arcus(), backupAgeHours: 3, ...quiet });
    assert.equal(r.status, "ok");
    assert.equal(r.signals.health.engine.ok, true);
    assert.equal(r.signals.health.slo.p95Ms, 180);
    assert.equal(r.signals.backup.ageHours, 3);
    assert.deepEqual(Object.keys(r.signals), ["health", "backup", "capacity"]);
  });

  it("raises critical for a down engine, an old backup, a full disk; warning for 80 % disk", async () => {
    const r = await collect(settings(), { fetch: arcus({ engine: 503 }), backupAgeHours: 30, ...quiet, disks: [{ path: "/", usedPercent: 93 }, { path: "/data", usedPercent: 82 }] });
    assert.equal(r.status, "critical");
    const msgs = r.problems.map((p) => `${p.level}: ${p.message}`);
    assert.ok(msgs.some((m) => /critical: Engine not reachable/.test(m)));
    assert.ok(msgs.some((m) => /critical: Newest complete backup is 30 h old/.test(m)));
    assert.ok(msgs.some((m) => /critical: Disk \/ 93/.test(m)));
    assert.ok(msgs.some((m) => /warning: Disk \/data 82/.test(m)));
    const down = await collect(settings(), { fetch: async () => { throw new Error("refused"); }, backupAgeHours: null, ...quiet });
    assert.match(down.problems[0].message, /Application server not answering/);
  });

  it("reads the newest complete backup folder", () => {
    const dir = tmp();
    const mk = (name, files) => {
      mkdirSync(join(dir, name));
      for (const f of files) writeFileSync(join(dir, name, f), "x");
    };
    mk("20261203T020000Z", ["itop.sql.gz", "arcus_bff.sql.gz", "itop-files.tar.gz"]);
    mk("20261204T020000Z", ["itop.sql.gz"]); // incomplete: ignored
    assert.equal(backupAgeHours(dir, Date.parse("2026-12-04T08:00:00Z")), 30);
    assert.equal(backupAgeHours(tmp()), Infinity);
    assert.equal(backupAgeHours(""), null);
  });

  it("settings come from the environment, then the file", () => {
    const dir = tmp();
    const file = join(dir, "s.env");
    writeFileSync(file, "# comment\nSITE_ID=acme\nSITE_SENDER_URL='https://ops.example/i'\nCAPACITY_PATHS=/, /data\n");
    const s = loadSettings({ SITE_ID: "override" }, file);
    assert.equal(s.siteId, "override");
    assert.equal(s.url, "https://ops.example/i");
    assert.deepEqual(s.capacityPaths, ["/", "/data"]);
    assert.equal(loadSettings({ SITE_SENDER_ENABLED: "off" }, file).enabled, false);
  });

  it("end to end: signed reports reach the receiver, problems become desk events; replays and wrong keys are refused", async () => {
    const events = [];
    const rx = createReceiver({
      keys: { "acme-prod": "k3y" },
      reportsDir: tmp(),
      eventsUrl: "https://desk.example/api/events/ingest",
      eventsToken: "t",
      fetch: async (_u, init) => {
        events.push(...JSON.parse(init.body).events);
        return new Response("{}", { status: 202 });
      },
    });
    // The sender posts through the receiver's handler (no network).
    const viaReceiver = async (_url, init) => {
      const r = await rx.handle(init.body, init.headers);
      return new Response(JSON.stringify({ message: r.message }), { status: r.status });
    };
    const s = settings();
    const report = await collect(s, { fetch: arcus({ engine: 503 }), backupAgeHours: 2, ...quiet });
    const out = await send(s, report, { fetch: viaReceiver });
    assert.deepEqual([out.sent, out.error], [1, undefined]);
    assert.equal(events.length, 1);
    assert.equal(events[0].severity, "critical");
    assert.equal(events[0].resource, "acme-prod");

    const body = JSON.stringify(report);
    const headers = sign(body, "k3y");
    assert.equal((await rx.handle(body, headers)).status, 409, "the same timestamp again is a replay");
    assert.equal((await rx.handle(body, sign(body, "wrong", Math.floor(Date.now() / 1000) + 1))).status, 401);
    assert.equal(verify(body, sign(body, "k3y", 1000), "k3y", 5000).ok, false, "stale");
    assert.equal((await rx.handle(JSON.stringify({ ...report, site: "stranger" }), headers)).status, 401);
  });

  it("spools reports while the operations centre is away and sends them in order later", async () => {
    const s = settings();
    const away = async () => new Response("", { status: 503 });
    const r1 = await collect(s, { fetch: arcus(), backupAgeHours: 1, ...quiet, now: Date.parse("2026-12-04T08:00:00Z") });
    const r2 = await collect(s, { fetch: arcus(), backupAgeHours: 1, ...quiet, now: Date.parse("2026-12-04T08:05:00Z") });
    assert.equal((await send(s, r1, { fetch: away })).spooled, 1);
    assert.equal((await send(s, r2, { fetch: away })).spooled, 2);
    const got = [];
    const back = async (_u, init) => {
      got.push(JSON.parse(init.body).sentAt);
      return new Response("{}", { status: 202 });
    };
    const r3 = await collect(s, { fetch: arcus(), backupAgeHours: 1, ...quiet, now: Date.parse("2026-12-04T08:10:00Z") });
    const out = await send(s, r3, { fetch: back });
    assert.equal(out.sent, 3);
    assert.deepEqual(got, ["2026-12-04T08:00:00.000Z", "2026-12-04T08:05:00.000Z", "2026-12-04T08:10:00.000Z"]);
    assert.equal(readdirSync(s.spoolDir).length, 0);
  });

  it("a site that stops reporting is raised as silent", async () => {
    const events = [];
    let t = Date.parse("2026-12-04T08:00:00Z");
    const rx = createReceiver({ keys: { a: "1", b: "2" }, reportsDir: tmp(), eventsUrl: "https://d/x", eventsToken: "t", now: () => t, startedAt: t, fetch: async (_u, init) => (events.push(...JSON.parse(init.body).events), new Response("{}")) });
    t += 16 * 60_000;
    assert.deepEqual(await rx.silent(), ["a", "b"]);
    assert.match(events[0].title, /no report for 15 minutes/);
    assert.equal(eventsFor({ site: "x", sentAt: "", problems: [] }).length, 0);
  });
});
