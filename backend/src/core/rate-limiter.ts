import { createHash } from "node:crypto";

/**
 * Where a limiter keeps its events. In memory each BFF instance counts on
 * its own; in MySQL (RATE_LIMIT_STORE=shared, the default with
 * SESSION_STORE=mysql) every instance behind the load balancer counts the
 * same events, so a client gets each limit once, not once per instance
 * (ARC-02).
 */
export interface RateStore {
  /** Event times (ms) for the key at or after `since`, oldest first. */
  recent(scope: string, key: string, since: number): Promise<number[]>;
  /** Records one event at `at`. */
  add(scope: string, key: string, at: number, windowMs: number): Promise<void>;
  clear(scope: string, key: string): Promise<void>;
  /**
   * Records an event only if fewer than `limit` are in the window: one step,
   * so concurrent requests cannot all slip in under the limit.
   */
  tryAdd(scope: string, key: string, at: number, windowMs: number, limit: number): Promise<boolean>;
  readonly shared: boolean;
}

/** One instance's events: tests, and a single development BFF. */
export class MemoryRateStore implements RateStore {
  readonly shared = false;
  private readonly hits = new Map<string, number[]>();

  async recent(scope: string, key: string, since: number): Promise<number[]> {
    const id = `${scope}\u0000${key}`;
    const kept = (this.hits.get(id) ?? []).filter((t) => t >= since);
    if (kept.length === 0) this.hits.delete(id);
    else this.hits.set(id, kept);
    return [...kept];
  }

  async add(scope: string, key: string, at: number, windowMs: number): Promise<void> {
    const id = `${scope}\u0000${key}`;
    const list = this.hits.get(id) ?? [];
    list.push(at);
    this.hits.set(id, list);
    if (this.hits.size > 10_000) {
      for (const [k, times] of this.hits) if (times.every((t) => at - t >= windowMs)) this.hits.delete(k);
    }
  }

  async clear(scope: string, key: string): Promise<void> {
    this.hits.delete(`${scope}\u0000${key}`);
  }

  async tryAdd(scope: string, key: string, at: number, windowMs: number, limit: number): Promise<boolean> {
    // No await between the count and the push: atomic on one event loop.
    const id = `${scope}\u0000${key}`;
    const kept = (this.hits.get(id) ?? []).filter((t) => t > at - windowMs);
    if (kept.length >= limit) {
      this.hits.set(id, kept);
      return false;
    }
    kept.push(at);
    this.hits.set(id, kept);
    return true;
  }
}

/** The slice of a mysql2 pool the shared store uses. */
export interface RateSqlPool {
  query(sql: string, values?: unknown[]): Promise<[unknown, unknown]>;
}

/**
 * Table `bff_rate_hits` in the BFF database. Keys (logins, addresses,
 * tenant ids) are stored as SHA-256 hashes, so the table holds no personal
 * data. Old rows are deleted on write and by an hourly sweep.
 */
export class MySqlRateStore implements RateStore {
  readonly shared = true;
  private init?: Promise<void>;
  private readonly sweeper: NodeJS.Timeout;

  constructor(
    private readonly pool: RateSqlPool,
    private readonly now: () => number = Date.now,
  ) {
    this.sweeper = setInterval(() => void this.sweep().catch(() => undefined), 60 * 60_000);
    this.sweeper.unref();
  }

  ready(): Promise<void> {
    this.init ??= this.pool
      .query(
        `CREATE TABLE IF NOT EXISTS bff_rate_hits (
           id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
           scope VARCHAR(64) NOT NULL,
           key_hash CHAR(64) NOT NULL,
           at_ms BIGINT NOT NULL,
           KEY by_key (scope, key_hash, at_ms),
           KEY by_time (at_ms)
         ) ENGINE=InnoDB`,
      )
      .then(() => undefined)
      .catch((error: unknown) => {
        this.init = undefined;
        throw error;
      });
    return this.init;
  }

  async recent(scope: string, key: string, since: number): Promise<number[]> {
    await this.ready();
    const [rows] = await this.pool.query(
      "SELECT at_ms FROM bff_rate_hits WHERE scope = ? AND key_hash = ? AND at_ms >= ? ORDER BY at_ms",
      [scope, hashKey(key), since],
    );
    return (rows as { at_ms: number | string }[]).map((r) => Number(r.at_ms));
  }

  async add(scope: string, key: string, at: number, windowMs: number): Promise<void> {
    await this.ready();
    const hash = hashKey(key);
    await this.pool.query("INSERT INTO bff_rate_hits (scope, key_hash, at_ms) VALUES (?, ?, ?)", [scope, hash, at]);
    await this.pool.query("DELETE FROM bff_rate_hits WHERE scope = ? AND key_hash = ? AND at_ms < ?", [
      scope,
      hash,
      at - windowMs,
    ]);
  }

  async clear(scope: string, key: string): Promise<void> {
    await this.ready();
    await this.pool.query("DELETE FROM bff_rate_hits WHERE scope = ? AND key_hash = ?", [scope, hashKey(key)]);
  }

  /**
   * Insert first, then count the window up to and including our own row: if
   * that is over the limit, take our row back. Under contention this can
   * refuse one request too many, never let one too many through.
   */
  async tryAdd(scope: string, key: string, at: number, windowMs: number, limit: number): Promise<boolean> {
    await this.ready();
    const hash = hashKey(key);
    const [result] = await this.pool.query("INSERT INTO bff_rate_hits (scope, key_hash, at_ms) VALUES (?, ?, ?)", [scope, hash, at]);
    const id = Number((result as { insertId?: number }).insertId ?? 0);
    const [rows] = await this.pool.query(
      "SELECT COUNT(*) AS n FROM bff_rate_hits WHERE scope = ? AND key_hash = ? AND at_ms > ? AND id <= ?",
      [scope, hash, at - windowMs, id],
    );
    const n = Number((rows as { n: number }[])[0]?.n ?? 0);
    if (n > limit) {
      await this.pool.query("DELETE FROM bff_rate_hits WHERE id = ?", [id]);
      return false;
    }
    if (id % 50 === 0) {
      await this.pool.query("DELETE FROM bff_rate_hits WHERE scope = ? AND key_hash = ? AND at_ms <= ?", [scope, hash, at - windowMs]);
    }
    return true;
  }

  /** No limiter's window is longer than a day. */
  async sweep(): Promise<void> {
    await this.ready();
    await this.pool.query("DELETE FROM bff_rate_hits WHERE at_ms < ?", [this.now() - 86_400_000]);
  }

  close(): void {
    clearInterval(this.sweeper);
  }
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/**
 * The store every named limiter uses when the BFF has a database: set once
 * by buildServices. Unset (tests, SESSION_STORE=memory), each limiter keeps
 * its events in its own memory, as before.
 */
let sharedStore: RateStore | undefined;
export function useSharedRateStore(store: RateStore | undefined): void {
  sharedStore = store;
}
export function sharedRateStore(): RateStore | undefined {
  return sharedStore;
}

/**
 * Counts events per key over a sliding window.
 *
 * A limiter with a `scope` name uses the shared store when one is set, so
 * the limit holds across every BFF instance; without one, or before a store
 * is set, it counts in its own memory. If the shared store fails, the
 * limiter falls back to its own memory for that call rather than letting
 * every request through or refusing them all.
 */
export class RateLimiter {
  private readonly local = new MemoryRateStore();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly scope?: string,
    private readonly store?: RateStore,
  ) {}

  private async use<T>(fn: (store: RateStore, scope: string) => Promise<T>): Promise<T> {
    const store = this.store ?? (this.scope ? sharedStore : undefined);
    const scope = this.scope ?? "local";
    if (!store) return fn(this.local, scope);
    try {
      return await fn(store, scope);
    } catch {
      return fn(this.local, scope);
    }
  }

  private recent(key: string): Promise<number[]> {
    const since = this.now() - this.windowMs + 1;
    return this.use((s, scope) => s.recent(scope, key, since));
  }

  /** Records an attempt; false when the key is over its limit. */
  async allow(key: string): Promise<boolean> {
    const at = this.now();
    return this.use((s, scope) => s.tryAdd(scope, key, at, this.windowMs, this.limit));
  }

  /** Whether the key has used up its limit, without recording anything. */
  async blocked(key: string): Promise<boolean> {
    return (await this.recent(key)).length >= this.limit;
  }

  /** Records one event against the key. */
  async record(key: string): Promise<void> {
    const at = this.now();
    await this.use((s, scope) => s.add(scope, key, at, this.windowMs));
  }

  /** Forgets the key's events, e.g. after a successful sign-in. */
  async clear(key: string): Promise<void> {
    await this.use((s, scope) => s.clear(scope, key));
  }

  /** Events the key may still have in the current window. */
  async remaining(key: string): Promise<number> {
    return Math.max(0, this.limit - (await this.recent(key)).length);
  }

  /** Milliseconds until the key may try again; 0 when it may now. */
  async retryAfterMs(key: string): Promise<number> {
    const recent = await this.recent(key);
    if (recent.length < this.limit) return 0;
    // The window frees up when the oldest event that keeps it full expires.
    const oldest = recent[recent.length - this.limit]!;
    return Math.max(0, oldest + this.windowMs - this.now());
  }
}
