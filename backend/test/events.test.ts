import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { AppError } from "../src/core/errors.js";
import { currentLane, serviceAccountBound } from "../src/core/request-context.js";
import {
  correlationKey,
  DEFAULT_EVENTS,
  EventIntakeService,
  MemoryEventQueue,
  parseEvents,
  type IncidentSink,
} from "../src/platform/events/index.js";
import { FakeItopClient, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

const TOKEN = "t".repeat(32);

/** Records what the worker would do in the engine. */
function sink(opts: { refuseLogOn?: string } = {}) {
  const created: Array<{ title: string; severity: string; lane: string; asService: boolean }> = [];
  const logs: Array<{ id: string; text: string }> = [];
  let n = 0;
  const s: IncidentSink = {
    async create({ title, severity }) {
      created.push({ title, severity, lane: currentLane(), asService: serviceAccountBound() });
      n += 1;
      return { id: String(n), ref: `I-${String(n).padStart(6, "0")}` };
    },
    async addLogEntry(id, text) {
      if (opts.refuseLogOn === id) throw new AppError("conflict", "closed");
      logs.push({ id, text });
    },
  };
  return { s, created, logs };
}

function service(clock: { t: number }, s: IncidentSink, overrides: Partial<typeof DEFAULT_EVENTS> = {}) {
  return new EventIntakeService({ ...DEFAULT_EVENTS, token: TOKEN, ...overrides }, new MemoryEventQueue(), s, undefined, () => clock.t);
}

const at = (ms: number) => new Date(Date.UTC(2026, 11, 4, 9, 0, 0) + ms).toISOString();

describe("event intake (ARC-17)", () => {
  it("validates events and builds the correlation key without the numbers", () => {
    const [e] = parseEvents({ source: "zabbix", resource: "db01", title: "Disk /var 95% full", severity: "MAJOR" });
    assert.equal(e!.severity, "major");
    assert.equal(correlationKey(e!), correlationKey({ ...e!, title: "Disk /var 97.5% full" }));
    assert.notEqual(correlationKey(e!), correlationKey({ ...e!, resource: "db02" }));
    assert.equal(correlationKey({ ...e!, key: "fp-1" }), "zabbix|k|fp-1");
    assert.throws(() => parseEvents({ source: "x" }), /title/);
    assert.throws(() => parseEvents({ source: "x", title: "y", severity: "boom" }), /severity/);
    assert.throws(() => parseEvents({ events: Array.from({ length: 501 }, () => ({ source: "x", title: "y" })) }), /500/);
  });

  it("folds a storm of one fault into one incident, in the background lane as the service account", async () => {
    const clock = { t: Date.parse(at(0)) };
    const { s, created, logs } = sink();
    const events = service(clock, s, { batchSize: 1000 });
    const storm = Array.from({ length: 300 }, (_, i) => ({ source: "prom", resource: "web1", title: `CPU ${80 + (i % 20)}%`, severity: "warning", occurredAt: at(i * 1000) }));
    await events.accept(parseEvents(storm));
    const first = await events.drain();
    assert.equal(first.created, 300);
    assert.equal(first.incidents, 1);
    assert.equal(created.length, 1);
    assert.equal(created[0]!.lane, "background");
    assert.equal(created[0]!.asService, true);

    // More of the same 5 minutes later: appended, one entry for the batch.
    await events.accept(parseEvents([{ source: "prom", resource: "web1", title: "CPU 99%", severity: "critical", occurredAt: at(600_000) }]));
    const second = await events.drain();
    assert.equal(second.appended, 1);
    assert.equal(second.entries, 1);
    assert.equal(created.length, 1);
    assert.equal(logs.length, 1);
    assert.match(logs[0]!.text, /301 in all/);
  });

  it("opens a new incident once the window has passed, or when the old one refuses the entry", async () => {
    const clock = { t: Date.parse(at(0)) };
    const { s, created } = sink({ refuseLogOn: "2" });
    const events = service(clock, s, { correlationWindowMs: 60_000 });
    const e = (ms: number) => ({ source: "zbx", title: "Link down", resource: "sw1", severity: "major", occurredAt: at(ms) });
    await events.accept(parseEvents([e(0)]));
    await events.drain();
    await events.accept(parseEvents([e(120_000)])); // past the 1-minute window
    await events.drain();
    assert.equal(created.length, 2);
    await events.accept(parseEvents([e(130_000)])); // within, but incident 2 refuses (closed)
    await events.drain();
    assert.equal(created.length, 3);
  });

  it("drops an all-clear with nothing open, and logs one that clears an open incident", async () => {
    const clock = { t: Date.parse(at(0)) };
    const { s, created, logs } = sink();
    const events = service(clock, s);
    await events.accept(parseEvents([{ source: "zbx", title: "Ping", severity: "ok" }]));
    assert.equal((await events.drain()).dropped, 1);
    await events.accept(parseEvents([{ source: "zbx", title: "Ping lost", severity: "critical", occurredAt: at(0) }]));
    await events.drain();
    await events.accept(parseEvents([{ source: "zbx", title: "Ping lost", severity: "ok", occurredAt: at(30_000) }]));
    await events.drain();
    assert.equal(created.length, 1);
    assert.match(logs[0]!.text, /cleared/);
  });

  it("refuses a whole batch with 429 and Retry-After when the queue is full (back-pressure)", async () => {
    const clock = { t: Date.parse(at(0)) };
    const events = service(clock, sink().s, { queueMax: 100 });
    await events.accept(parseEvents(Array.from({ length: 90 }, (_, i) => ({ source: "s", title: `t${i}` }))));
    await assert.rejects(
      events.accept(parseEvents(Array.from({ length: 20 }, () => ({ source: "s", title: "x" })))),
      (e: unknown) => e instanceof AppError && e.code === "rate_limited",
    );
    assert.equal((await events.stats()).depth, 90);
  });

  it("retries a failing group and sets it aside after the last attempt", async () => {
    const clock = { t: Date.parse(at(0)) };
    const s: IncidentSink = {
      create: async () => {
        throw new AppError("upstream_unavailable", "down");
      },
      addLogEntry: async () => {},
    };
    const events = service(clock, s, { maxAttempts: 2 });
    await events.accept(parseEvents([{ source: "s", title: "x", severity: "major" }]));
    assert.equal((await events.drain()).failed, 1);
    assert.equal((await events.stats()).depth, 1);
    assert.equal((await events.drain()).failed, 1);
    const st = await events.stats();
    assert.equal(st.depth, 0);
    assert.equal(st.failed, 1);
  });
});

describe("event intake routes", () => {
  function app() {
    const fake = new FakeItopClient();
    const schema = sampleSchema();
    const config = testConfig();
    config.events = { token: TOKEN, queueMax: 3, batchSize: 10, intervalMs: 60_000, correlationWindowMs: 60_000, worker: false, concurrency: 2 };
    const built = buildApp(config, {
      client: fake.asClient(),
      schema,
      navigation: sampleNavigation(schema),
      dashboards: sampleDashboards(fake.asClient(), schema),
    });
    after(() => built.app.close());
    return built.app;
  }

  it("needs the token, accepts with 202, and answers 429 with Retry-After when full", async () => {
    const server = app();
    const body = { events: [{ source: "zbx", title: "Disk full" }, { source: "zbx", title: "CPU" }] };
    const refused = await server.inject({ method: "POST", url: "/api/events/ingest", payload: body, headers: { authorization: "Bearer wrong" } });
    assert.equal(refused.statusCode, 401);
    const ok = await server.inject({ method: "POST", url: "/api/events/ingest", payload: body, headers: { authorization: `Bearer ${TOKEN}` } });
    assert.equal(ok.statusCode, 202, ok.body);
    assert.deepEqual(JSON.parse(ok.body), { accepted: 2, depth: 2 });
    const full = await server.inject({ method: "POST", url: "/api/events/ingest", payload: body, headers: { "x-events-token": TOKEN } });
    assert.equal(full.statusCode, 429);
    assert.ok(Number(full.headers["retry-after"]) >= 1);
    const health = await server.inject({ method: "GET", url: "/health/lanes" });
    assert.equal((JSON.parse(health.body) as { events: { depth: number } }).events.depth, 2);
  });
});
