import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runAs } from "../src/core/request-context.js";
import { BACKOFF_MS, MemoryOutboxStore, MySqlOutboxStore, OutboxMailer } from "../src/platform/auth/mail-outbox.js";
import type { Mail } from "../src/platform/auth/mailer.js";
import { Sealer } from "../src/platform/auth/seal.js";
import { MemoryTenantUsageStore, StorageQuota } from "../src/platform/tenancy/tenant-limits.js";

const mail = (over: Partial<Mail> = {}): Mail => ({ to: "ana@example.test", subject: "Hi", text: "t", html: "<p>t</p>", ...over });

describe("mail outbox (HA-08, HA-09)", () => {
  it("delivers at once when SMTP answers", async () => {
    const sent: Mail[] = [];
    const outbox = new OutboxMailer({ send: async (m) => void sent.push(m) }, new MemoryOutboxStore());
    await outbox.send(mail());
    assert.equal(sent.length, 1);
    assert.deepEqual(await outbox.stats(), { pending: 0, failed: 0, sent: 1, oldestPendingSeconds: 0 });
  });

  it("keeps an email through an SMTP outage and retries on the back-off schedule", async () => {
    const clock = { t: 1_000_000 };
    let up = false;
    const sent: Mail[] = [];
    const outbox = new OutboxMailer(
      { send: async (m) => (up ? void sent.push(m) : Promise.reject(new Error("ECONNREFUSED"))) },
      new MemoryOutboxStore(),
      undefined,
      { now: () => clock.t },
    );
    await outbox.send(mail()); // does not throw
    assert.equal((await outbox.stats()).pending, 1);
    assert.equal(await outbox.drain(), 0, "not due before the first back-off");
    clock.t += BACKOFF_MS[0]!;
    assert.equal(await outbox.drain(), 0, "still down");
    up = true;
    clock.t += BACKOFF_MS[1]! - 1;
    assert.equal(await outbox.drain(), 0, "second back-off not over");
    clock.t += 1;
    assert.equal(await outbox.drain(), 1);
    assert.equal(sent.length, 1);
  });

  it("sets an email aside after the last attempt, and says so", async () => {
    const clock = { t: 0 };
    const errors: unknown[] = [];
    const outbox = new OutboxMailer(
      { send: async () => Promise.reject(new Error("550 mailbox unavailable")) },
      new MemoryOutboxStore(),
      { error: (o: unknown) => errors.push(o), warn: () => {}, info: () => {}, debug: () => {} } as never,
      { now: () => clock.t, maxAttempts: 3 },
    );
    await outbox.send(mail());
    for (let i = 0; i < 5; i++) {
      clock.t += 24 * 3_600_000;
      await outbox.drain();
    }
    const stats = await outbox.stats();
    assert.equal(stats.failed, 1);
    assert.equal(stats.pending, 0);
    assert.equal(errors.length, 1);
  });

  it("queues an email once per key: a job killed after queueing and run again sends nothing new", async () => {
    const sent: Mail[] = [];
    const db = new MemoryOutboxStore();
    // Process 1 queues the notification, then dies before recording that it did.
    await new OutboxMailer({ send: async (m) => void sent.push(m) }, db).send(mail({ dedupeKey: "notify:I-1:assigned" }));
    // Process 2 (after the restart) does the same work again.
    await new OutboxMailer({ send: async (m) => void sent.push(m) }, db).send(mail({ dedupeKey: "notify:I-1:assigned" }));
    assert.equal(sent.length, 1);
    // A different event is a different email.
    await new OutboxMailer({ send: async (m) => void sent.push(m) }, db).send(mail({ dedupeKey: "notify:I-1:resolved" }));
    assert.equal(sent.length, 2);
  });

  it("two instances draining the same queue never send one email twice", async () => {
    const clock = { t: 0 };
    let up = false;
    const sent: Mail[] = [];
    const transport = { send: async (m: Mail) => (up ? void sent.push(m) : Promise.reject(new Error("down"))) };
    const db = new MemoryOutboxStore();
    const a = new OutboxMailer(transport, db, undefined, { now: () => clock.t });
    const b = new OutboxMailer(transport, db, undefined, { now: () => clock.t });
    for (let i = 0; i < 10; i++) await a.send(mail({ to: `u${i}@x.test` }));
    up = true;
    clock.t += BACKOFF_MS[0]!;
    const [na, nb] = await Promise.all([a.drain(5), b.drain(5)]);
    assert.equal(na + nb, 10);
    assert.equal(new Set(sent.map((m) => m.to)).size, 10);
    assert.equal(sent.length, 10);
  });

  it("an instance killed mid-send leaves the email to another once its lease runs out", async () => {
    const clock = { t: 0 };
    const sent: Mail[] = [];
    const db = new MemoryOutboxStore();
    let hang = true;
    const stuck = new OutboxMailer(
      { send: () => (hang ? new Promise<void>(() => {}) : Promise.resolve()) },
      db,
      undefined,
      { now: () => clock.t, leaseMs: 60_000 },
    );
    void stuck.send(mail()); // never returns: the process is gone
    await new Promise((r) => setImmediate(r));
    hang = false;
    const other = new OutboxMailer({ send: async (m) => void sent.push(m) }, db, undefined, { now: () => clock.t, leaseMs: 60_000 });
    assert.equal(await other.drain(), 0, "still leased");
    clock.t += 60_001;
    assert.equal(await other.drain(), 1);
    assert.equal(sent.length, 1);
  });

  it("MySqlOutboxStore seals the email (a reset link is never stored readable) and ignores a repeated key", async () => {
    const rows = new Map<string, { body: Buffer }>();
    const queries: string[] = [];
    const pool = {
      query: async (sql: string, values: unknown[] = []) => {
        queries.push(sql);
        if (sql.startsWith("INSERT IGNORE")) {
          const id = values[0] as string;
          if (rows.has(id)) return [{ affectedRows: 0 }, []];
          rows.set(id, { body: values[1] as Buffer });
          return [{ affectedRows: 1 }, []];
        }
        return [[], []];
      },
    };
    const store = new MySqlOutboxStore(pool as never, new Sealer("s".repeat(32), "mail-outbox"));
    const row = { id: "a".repeat(64), mail: mail({ text: "https://desk/reset?token=SECRET123" }), attempts: 0, nextAt: 0 };
    assert.equal(await store.enqueue(row, 0), true);
    assert.equal(await store.enqueue(row, 0), false);
    assert.ok(!rows.get(row.id)!.body.toString("latin1").includes("SECRET123"));
  });
});

describe("tenant storage quota (PRF-07)", () => {
  const acme = { id: "acme", name: "Acme", orgIds: [1] };
  const globex = { id: "globex", name: "Globex", orgIds: [2] };

  it("refuses an upload past the tenant's quota, counts per tenant, and gives space back", async () => {
    const quota = new StorageQuota({ requestsPerMinute: 0, storageMb: 0, overrides: { acme: { storageMb: 1 } } }, new MemoryTenantUsageStore());
    const half = 512 * 1024;
    await runAs(undefined, () => quota.reserve(half), acme);
    await runAs(undefined, () => quota.reserve(half), acme);
    await assert.rejects(runAs(undefined, () => quota.reserve(1), acme), (e: unknown) => {
      assert.equal((e as { code?: string }).code, "payload_too_large");
      return true;
    });
    // Another tenant (no quota) is not affected by Acme filling its share.
    await runAs(undefined, () => quota.reserve(50 * 1024 * 1024), globex);
    // Removing a file frees its space; an upload that fails is not counted.
    await runAs(undefined, () => quota.release(half), acme);
    const undo = await runAs(undefined, () => quota.reserve(half), acme);
    await undo();
    assert.equal((await quota.status("acme")).usedBytes, half);
  });
});
