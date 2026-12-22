import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  MemoryRateStore,
  MySqlRateStore,
  RateLimiter,
  type RateSqlPool,
  useSharedRateStore,
} from "../src/core/rate-limiter.js";

describe("RateLimiter", () => {
  afterEach(() => useSharedRateStore(undefined));

  it("lets attempts through again once the window has passed", async () => {
    const clock = { t: 0 };
    const limiter = new RateLimiter(2, 1000, () => clock.t);
    assert.equal(await limiter.allow("k"), true);
    assert.equal(await limiter.allow("k"), true);
    assert.equal(await limiter.allow("k"), false);
    clock.t = 1001;
    assert.equal(await limiter.allow("k"), true);
  });

  it("counts only what is recorded, and forgets a cleared key", async () => {
    const clock = { t: 0 };
    const limiter = new RateLimiter(2, 1000, () => clock.t);
    assert.equal(await limiter.blocked("k"), false);
    await limiter.record("k");
    clock.t = 100;
    await limiter.record("k");
    assert.equal(await limiter.blocked("k"), true);
    assert.equal(await limiter.blocked("other"), false);
    // Free again when the first event leaves the window.
    assert.equal(await limiter.retryAfterMs("k"), 900);
    await limiter.clear("k");
    assert.equal(await limiter.blocked("k"), false);
    assert.equal(await limiter.retryAfterMs("k"), 0);
  });

  it("holds one limit across several BFF instances that share a store (ARC-02)", async () => {
    const clock = { t: 0 };
    const shared = new MemoryRateStore();
    // Two "instances": separate limiter objects, the same named scope and store.
    const podA = new RateLimiter(3, 60_000, () => clock.t, "signin-login", shared);
    const podB = new RateLimiter(3, 60_000, () => clock.t, "signin-login", shared);
    assert.equal(await podA.allow("paul"), true);
    assert.equal(await podB.allow("paul"), true);
    assert.equal(await podA.allow("paul"), true);
    // Without sharing each pod would allow three; together they allow three.
    assert.equal(await podB.allow("paul"), false);
    assert.equal(await podA.allow("paul"), false);
    // Another scope is counted apart.
    const other = new RateLimiter(3, 60_000, () => clock.t, "reset-address", shared);
    assert.equal(await other.allow("paul"), true);
  });

  it("uses the store set for the process when it has a scope name, and its own memory without one", async () => {
    const shared = new MemoryRateStore();
    useSharedRateStore(shared);
    const named1 = new RateLimiter(1, 60_000, Date.now, "x");
    const named2 = new RateLimiter(1, 60_000, Date.now, "x");
    assert.equal(await named1.allow("k"), true);
    assert.equal(await named2.allow("k"), false);
    const unnamed1 = new RateLimiter(1, 60_000);
    const unnamed2 = new RateLimiter(1, 60_000);
    assert.equal(await unnamed1.allow("k"), true);
    assert.equal(await unnamed2.allow("k"), true);
  });

  it("falls back to its own memory when the shared store is down", async () => {
    const broken = new MySqlRateStore({ query: async () => Promise.reject(new Error("ECONNREFUSED")) });
    broken.close();
    const limiter = new RateLimiter(1, 60_000, Date.now, "x", broken);
    assert.equal(await limiter.allow("k"), true);
    assert.equal(await limiter.allow("k"), false);
  });

  it("MySqlRateStore stores hashed keys only and deletes rows out of the window", async () => {
    const calls: { sql: string; values: unknown[] }[] = [];
    const rows: { scope: string; key_hash: string; at_ms: number }[] = [];
    const pool: RateSqlPool = {
      query: async (sql: string, values: unknown[] = []) => {
        calls.push({ sql, values });
        if (sql.startsWith("INSERT")) rows.push({ scope: values[0] as string, key_hash: values[1] as string, at_ms: values[2] as number });
        if (sql.startsWith("SELECT")) {
          return [rows.filter((r) => r.scope === values[0] && r.key_hash === values[1] && r.at_ms >= (values[2] as number)), []];
        }
        return [[], []];
      },
    };
    const store = new MySqlRateStore(pool, () => 10_000);
    store.close();
    await store.add("signin-login", "paul@example.test", 5_000, 1_000);
    assert.equal(rows.length, 1);
    assert.match(rows[0]!.key_hash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(calls).includes("paul@example.test"));
    assert.deepEqual(await store.recent("signin-login", "paul@example.test", 4_000), [5_000]);
    assert.ok(calls.some((c) => c.sql.startsWith("DELETE") && c.values[2] === 4_000));
  });
});

/**
 * Against a real MySQL 8, two stores on two pools (two "instances"). Opt-in:
 * RATE_TEST_MYSQL_URL=mysql://user:pass@127.0.0.1:3306/<scratch database>.
 */
const URL_ = process.env["RATE_TEST_MYSQL_URL"];
describe("MySqlRateStore (needs RATE_TEST_MYSQL_URL)", { skip: !URL_ }, () => {
  it("two instances share one limit", async () => {
    const { createDbPool } = await import("../src/shared/mysql-pool.js");
    const a = createDbPool({ uri: URL_!, connectionLimit: 2 });
    const b = createDbPool({ uri: URL_!, connectionLimit: 2 });
    try {
      await a.query("DROP TABLE IF EXISTS bff_rate_hits");
      const sa = new MySqlRateStore(a as unknown as RateSqlPool);
      const sb = new MySqlRateStore(b as unknown as RateSqlPool);
      sa.close();
      sb.close();
      const la = new RateLimiter(2, 60_000, Date.now, "t", sa);
      const lb = new RateLimiter(2, 60_000, Date.now, "t", sb);
      assert.equal(await la.allow("k"), true);
      assert.equal(await lb.allow("k"), true);
      assert.equal(await la.allow("k"), false);
      assert.equal(await lb.allow("k"), false);
    } finally {
      await a.query("DROP TABLE IF EXISTS bff_rate_hits").catch(() => undefined);
      await a.end();
      await b.end();
    }
  });
});
