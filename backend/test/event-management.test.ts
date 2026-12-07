import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import {
  DEFAULT_EVENTS,
  EventIntakeService,
  MemoryEventQueue,
  parseEvents,
  type IncidentSink,
} from "../src/platform/events/index.js";
import { FakeItopClient, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

/**
 * FUN-05: event management as a practice flow. Monitoring events arrive,
 * are correlated by fault, open one incident per fault, add to it while the
 * fault repeats, mark it cleared when the tool says "ok", open a new incident
 * when the fault comes back after the window, and show all of it on the
 * event console.
 */
const TOKEN = "e".repeat(32);
const MIN = 60_000;
const t0 = Date.UTC(2026, 11, 6, 8, 0, 0);
const at = (ms: number) => new Date(t0 + ms).toISOString();

function recordingSink() {
  const incidents: Array<{ id: string; ref: string; title: string; severity: string; log: string[] }> = [];
  const sink: IncidentSink = {
    async create({ title, severity }) {
      const id = String(incidents.length + 1);
      const ref = `I-${id.padStart(6, "0")}`;
      incidents.push({ id, ref, title, severity, log: [] });
      return { id, ref };
    },
    async addLogEntry(id, text) {
      incidents.find((i) => i.id === id)!.log.push(text);
    },
  };
  return { sink, incidents };
}

function setup() {
  const clock = { t: t0 };
  const { sink, incidents } = recordingSink();
  const events = new EventIntakeService({ ...DEFAULT_EVENTS, token: TOKEN }, new MemoryEventQueue(), sink, undefined, () => clock.t);
  const send = async (list: unknown[]) => {
    await events.accept(parseEvents(list));
    return events.drain();
  };
  return { clock, events, incidents, send };
}

describe("event management practice flow", () => {
  it("events → correlation → incident → cleared → console", async () => {
    const { clock, events, incidents, send } = setup();

    // 1. A database disk fills: two tools report it, one storm each.
    const first = await send([
      { source: "zabbix", resource: "db01", title: "Disk /var 91% full", severity: "major", occurredAt: at(0) },
      { source: "zabbix", resource: "db01", title: "Disk /var 93% full", severity: "major", occurredAt: at(1 * MIN) },
      { source: "prometheus", resource: "web01", title: "HTTP 5xx rate high", severity: "critical", occurredAt: at(1 * MIN) },
    ]);
    assert.equal(first.incidents, 2, "one incident per fault");
    assert.deepEqual(incidents.map((i) => i.severity).sort(), ["critical", "major"]);

    // 2. The disk keeps filling within the window: no new incident, a case-log entry.
    clock.t = t0 + 5 * MIN;
    const second = await send([{ source: "zabbix", resource: "db01", title: "Disk /var 97% full", severity: "critical", occurredAt: at(5 * MIN) }]);
    assert.equal(second.incidents, 0);
    assert.equal(second.entries, 1);
    const disk = incidents.find((i) => i.title.includes("Disk"))!;
    assert.match(disk.log[0]!, /3 in all/);

    // 3. The tool reports it fixed: the incident hears so and the fault shows cleared.
    clock.t = t0 + 8 * MIN;
    await send([{ source: "zabbix", resource: "db01", title: "Disk /var 60% full", severity: "ok", occurredAt: at(8 * MIN) }]);
    assert.match(disk.log[1]!, /reports the fault cleared/);
    let console_ = await events.correlations();
    const diskRow = console_.find((c) => c.ref === disk.ref)!;
    assert.equal(diskRow.state, "cleared");
    assert.equal(diskRow.count, 4);
    assert.equal(diskRow.title, "Disk /var 91% full");
    assert.equal(console_.find((c) => c.ref !== disk.ref)!.state, "open");

    // 4. An "all clear" for a fault never seen opens nothing.
    const stray = await send([{ source: "zabbix", resource: "app9", title: "Service up", severity: "ok", occurredAt: at(9 * MIN) }]);
    assert.equal(stray.dropped, 1);
    assert.equal(incidents.length, 2);

    // 5. The disk fills again within the window: back on the same incident, open again.
    clock.t = t0 + 10 * MIN;
    await send([{ source: "zabbix", resource: "db01", title: "Disk /var 95% full", severity: "major", occurredAt: at(10 * MIN) }]);
    assert.equal(incidents.length, 2);
    console_ = await events.correlations();
    assert.equal(console_.find((c) => c.ref === disk.ref)!.state, "open");

    // 6. Hours later, past the window: a new incident for the same fault.
    clock.t = t0 + 4 * 60 * MIN;
    const later = await send([{ source: "zabbix", resource: "db01", title: "Disk /var 92% full", severity: "major", occurredAt: at(4 * 60 * MIN) }]);
    assert.equal(later.incidents, 1);
    assert.equal(incidents.length, 3);
    console_ = await events.correlations();
    assert.equal(console_[0]!.ref, incidents[2]!.ref, "newest first");
    assert.equal(console_.find((c) => c.ref === incidents[1]!.ref && c.title?.includes("5xx"))?.state, "quiet", "the web fault went quiet");
  });

  it("serves the console to administrators at /api/admin/events/correlations", async () => {
    const fake = new FakeItopClient();
    const schema = sampleSchema();
    const config = testConfig();
    config.events = { token: TOKEN, queueMax: 100, batchSize: 10, intervalMs: 60_000, correlationWindowMs: 60_000, worker: false, concurrency: 2 };
    const { app, services } = buildApp(config, {
      client: fake.asClient(),
      schema,
      navigation: sampleNavigation(schema),
      dashboards: sampleDashboards(fake.asClient(), schema),
    });
    try {
      assert.ok(services.events, "event intake is on");
      const post = await app.inject({
        method: "POST",
        url: "/api/events/ingest",
        headers: { authorization: `Bearer ${TOKEN}` },
        payload: { source: "zabbix", resource: "db01", title: "Disk full", severity: "major" },
      });
      assert.equal(post.statusCode, 202);
      const res = await app.inject({ method: "GET", url: "/api/admin/events/correlations" });
      assert.equal(res.statusCode, 200);
      assert.ok(Array.isArray(res.json().items));
    } finally {
      await app.close();
    }
  });
});
