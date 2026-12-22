import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { MySqlEventQueue } from "../src/platform/events/index.js";
import { createDbPool } from "../src/shared/mysql-pool.js";

/**
 * The durable event queue against a real MySQL 8 (ARC-17). Opt-in: set
 * EVENTS_TEST_MYSQL_URL=mysql://user:pass@127.0.0.1:3306/<scratch database>.
 * The tables are dropped at the end; never point it at a database in use.
 */
const URL_ = process.env["EVENTS_TEST_MYSQL_URL"];

describe("MySqlEventQueue (needs EVENTS_TEST_MYSQL_URL)", { skip: !URL_ }, () => {
  const pool = createDbPool({ uri: URL_ ?? "mysql://x@127.0.0.1/x", connectionLimit: 4 });
  after(async () => {
    await pool.query("DROP TABLE IF EXISTS bff_event_queue, bff_event_correlation").catch(() => undefined);
    await pool.end();
  });
  const ev = (id: string, ms: number) => ({
    id,
    key: "zbx|db01|disk",
    source: "zbx",
    title: "Disk",
    severity: "major" as const,
    receivedAt: new Date(Date.now() - 60_000 + ms).toISOString(),
    occurredAt: new Date(Date.now() - 60_000 + ms).toISOString(),
    attempts: 0,
  });

  it("queues, claims without double-taking, acks, retries and sets aside", async () => {
    await pool.query("DROP TABLE IF EXISTS bff_event_queue, bff_event_correlation");
    const q = new MySqlEventQueue(pool);
    await q.enqueue([ev("00000000-0000-0000-0000-000000000001", 0), ev("00000000-0000-0000-0000-000000000002", 1), ev("00000000-0000-0000-0000-000000000003", 2)]);
    assert.equal((await q.stats()).depth, 3);

    // Two workers at once: no event goes to both.
    const [a, b] = await Promise.all([q.claim(2, 60_000), q.claim(2, 60_000)]);
    const ids = [...a, ...b].map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids.length, 3);
    assert.equal(a[0]?.title, "Disk");
    const st = await q.stats();
    assert.equal(st.depth, 0);
    assert.equal(st.inFlight, 3);

    await q.ack([ids[0]!]);
    await q.retry([ids[1]!], 5);
    await q.retry([ids[2]!], 1);
    const after1 = await q.stats();
    assert.equal(after1.depth, 1);
    assert.equal(after1.failed, 1);
    assert.ok(after1.oldestAgeSeconds >= 50, String(after1.oldestAgeSeconds));
    const again = await q.claim(10, 60_000);
    assert.deepEqual(again.map((e) => [e.id, e.attempts]), [[ids[1], 1]]);
  });

  it("gives an expired lease back", async () => {
    const q = new MySqlEventQueue(pool);
    await q.enqueue([ev("00000000-0000-0000-0000-000000000010", 0)]);
    assert.equal((await q.claim(1, 1)).length, 1);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await q.claim(1, 60_000)).length, 1);
  });

  it("keeps correlations", async () => {
    const q = new MySqlEventQueue(pool);
    const c = { key: "zbx|db01|disk", incidentId: "42", ref: "I-000042", firstSeen: "2026-12-04T09:00:00.000Z", lastSeen: "2026-12-04T09:05:00.000Z", count: 3 };
    await q.saveCorrelation(c);
    await q.saveCorrelation({ ...c, count: 4 });
    assert.deepEqual(await q.correlation(c.key), { ...c, count: 4 });
    assert.equal(await q.correlation("nope"), undefined);
  });
});
