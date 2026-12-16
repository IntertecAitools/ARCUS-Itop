import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "mysql2/promise";

import type { Logger } from "../../itop/client.js";
import type { Mail, Mailer } from "./mailer.js";
import type { Sealer } from "./seal.js";

/**
 * Outgoing email with retry (HA-08, HA-09). Every email the platform sends
 * (acknowledgements, assignment notices, reminders, reset links) goes into
 * an outbox first and is delivered from there:
 *
 * - SMTP down: the email stays queued and is retried with back-off (1, 5,
 *   15, 60 minutes, then every 4 hours) until it is delivered or set aside
 *   after `maxAttempts`. The ticket, reminder or reset that caused it is not
 *   held up and not failed.
 * - Idempotent: an email with a `dedupeKey` is queued once per key, so a
 *   job that is killed and runs again never queues it twice.
 * - Several BFF instances: a delivery is claimed with a lease, so two never
 *   send the same email at the same moment. A process killed after the SMTP
 *   server accepted an email but before it was marked sent sends it again
 *   when the lease runs out (at-least-once); its Message-ID is derived from
 *   the key, so mail clients show it once.
 */
export interface OutboxRow {
  id: string;
  mail: Mail;
  attempts: number;
  nextAt: number;
}

export interface OutboxStats {
  pending: number;
  /** Set aside after too many failures. */
  failed: number;
  sent: number;
  oldestPendingSeconds: number;
}

export interface OutboxStore {
  /** False when a row with this id exists already (the email was queued before). */
  enqueue(row: OutboxRow, at: number): Promise<boolean>;
  /** Up to `n` due emails (or just `onlyId`), leased for `leaseMs`. */
  claim(n: number, at: number, leaseMs: number, onlyId?: string): Promise<OutboxRow[]>;
  sent(id: string, at: number): Promise<void>;
  retry(id: string, attempts: number, nextAt: number, error: string, setAside: boolean): Promise<void>;
  stats(at: number): Promise<OutboxStats>;
}

export const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 4 * 60 * 60_000];
const backoff = (attempts: number) => BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!;

export const outboxId = (mail: Mail): string =>
  mail.dedupeKey ? createHash("sha256").update(mail.dedupeKey).digest("hex") : createHash("sha256").update(randomUUID()).digest("hex");

/** Tests and a single development BFF: lost on restart. */
export class MemoryOutboxStore implements OutboxStore {
  readonly rows = new Map<string, OutboxRow & { state: "pending" | "sent" | "failed"; leaseUntil: number; createdAt: number; lastError?: string }>();

  async enqueue(row: OutboxRow, at: number): Promise<boolean> {
    if (this.rows.has(row.id)) return false;
    this.rows.set(row.id, { ...row, state: "pending", leaseUntil: 0, createdAt: at });
    return true;
  }

  async claim(n: number, at: number, leaseMs: number, onlyId?: string): Promise<OutboxRow[]> {
    const out: OutboxRow[] = [];
    for (const r of [...this.rows.values()].sort((a, b) => a.nextAt - b.nextAt)) {
      if (out.length >= n) break;
      if (onlyId && r.id !== onlyId) continue;
      if (r.state !== "pending" || r.nextAt > at || r.leaseUntil > at) continue;
      r.leaseUntil = at + leaseMs;
      out.push({ id: r.id, mail: r.mail, attempts: r.attempts, nextAt: r.nextAt });
    }
    return out;
  }

  async sent(id: string): Promise<void> {
    const r = this.rows.get(id);
    if (r) Object.assign(r, { state: "sent", leaseUntil: 0 });
  }

  async retry(id: string, attempts: number, nextAt: number, error: string, setAside: boolean): Promise<void> {
    const r = this.rows.get(id);
    if (r) Object.assign(r, { attempts, nextAt, lastError: error, leaseUntil: 0, state: setAside ? "failed" : "pending" });
  }

  async stats(at: number): Promise<OutboxStats> {
    const all = [...this.rows.values()];
    const pending = all.filter((r) => r.state === "pending");
    const oldest = Math.min(...pending.map((r) => r.createdAt), at);
    return {
      pending: pending.length,
      failed: all.filter((r) => r.state === "failed").length,
      sent: all.filter((r) => r.state === "sent").length,
      oldestPendingSeconds: Math.max(0, Math.round((at - oldest) / 1000)),
    };
  }
}

/**
 * Table `bff_mail_outbox` in the BFF database. The email (which may hold a
 * reset link) is sealed with AES-256-GCM under SESSION_SECRET, so the table
 * never holds it readable. Sent rows are kept 7 days to keep keys unique,
 * then swept.
 */
export class MySqlOutboxStore implements OutboxStore {
  private init?: Promise<void>;

  constructor(
    private readonly pool: Pick<Pool, "query">,
    private readonly sealer: Sealer,
  ) {}

  private ready(): Promise<void> {
    this.init ??= (async () => {
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_mail_outbox (
           id CHAR(64) NOT NULL PRIMARY KEY,
           body MEDIUMBLOB NOT NULL,
           state VARCHAR(8) NOT NULL DEFAULT 'pending',
           attempts INT NOT NULL DEFAULT 0,
           next_at BIGINT NOT NULL,
           lease_until BIGINT NOT NULL DEFAULT 0,
           claim_token CHAR(36) NULL,
           last_error VARCHAR(500) NULL,
           created_at BIGINT NOT NULL,
           KEY due (state, next_at),
           KEY claimed (claim_token)
         ) ENGINE=InnoDB`,
      );
    })().catch((error: unknown) => {
      this.init = undefined;
      throw error;
    });
    return this.init;
  }

  async enqueue(row: OutboxRow, at: number): Promise<boolean> {
    await this.ready();
    const [result] = await this.pool.query(
      "INSERT IGNORE INTO bff_mail_outbox (id, body, attempts, next_at, created_at) VALUES (?, ?, ?, ?, ?)",
      [row.id, this.sealer.seal(JSON.stringify(row.mail), row.id), row.attempts, row.nextAt, at],
    );
    return Number((result as { affectedRows?: number }).affectedRows ?? 0) > 0;
  }

  async claim(n: number, at: number, leaseMs: number, onlyId?: string): Promise<OutboxRow[]> {
    await this.ready();
    const token = randomUUID();
    // One UPDATE claims: InnoDB re-checks the WHERE on the locked row, so
    // two instances never claim the same email (as in the event queue).
    await this.pool.query(
      `UPDATE bff_mail_outbox SET lease_until = ?, claim_token = ?
       WHERE state = 'pending' AND next_at <= ? AND lease_until <= ?${onlyId ? " AND id = ?" : ""}
       ORDER BY next_at LIMIT ?`,
      [at + leaseMs, token, at, at, ...(onlyId ? [onlyId] : []), n],
    );
    const [rows] = await this.pool.query("SELECT id, body, attempts, next_at FROM bff_mail_outbox WHERE claim_token = ?", [token]);
    const out: OutboxRow[] = [];
    for (const r of rows as { id: string; body: Buffer; attempts: number; next_at: number }[]) {
      const plain = this.sealer.open(r.body, r.id);
      if (!plain) {
        // Sealed under an older SESSION_SECRET: undeliverable, set aside.
        await this.retry(r.id, Number(r.attempts) + 1, Number(r.next_at), "sealed with another secret", true);
        continue;
      }
      out.push({ id: r.id, mail: JSON.parse(plain) as Mail, attempts: Number(r.attempts), nextAt: Number(r.next_at) });
    }
    return out;
  }

  async sent(id: string, at: number): Promise<void> {
    await this.ready();
    await this.pool.query("UPDATE bff_mail_outbox SET state = 'sent', lease_until = 0, claim_token = NULL WHERE id = ?", [id]);
    await this.pool.query("DELETE FROM bff_mail_outbox WHERE state = 'sent' AND created_at < ?", [at - 7 * 86_400_000]);
  }

  async retry(id: string, attempts: number, nextAt: number, error: string, setAside: boolean): Promise<void> {
    await this.ready();
    await this.pool.query(
      "UPDATE bff_mail_outbox SET attempts = ?, next_at = ?, last_error = ?, state = ?, lease_until = 0, claim_token = NULL WHERE id = ?",
      [attempts, nextAt, error.slice(0, 500), setAside ? "failed" : "pending", id],
    );
  }

  async stats(at: number): Promise<OutboxStats> {
    await this.ready();
    const [rows] = await this.pool.query(
      "SELECT state, COUNT(*) AS n, MIN(created_at) AS oldest FROM bff_mail_outbox GROUP BY state",
    );
    const by = new Map((rows as { state: string; n: number; oldest: number }[]).map((r) => [r.state, r]));
    const oldest = by.get("pending")?.oldest;
    return {
      pending: Number(by.get("pending")?.n ?? 0),
      failed: Number(by.get("failed")?.n ?? 0),
      sent: Number(by.get("sent")?.n ?? 0),
      oldestPendingSeconds: oldest ? Math.max(0, Math.round((at - Number(oldest)) / 1000)) : 0,
    };
  }
}

export interface OutboxOptions {
  maxAttempts?: number;
  intervalMs?: number;
  leaseMs?: number;
  now?: () => number;
}

/** A Mailer that queues, then delivers through `transport` with retries. */
export class OutboxMailer implements Mailer {
  private readonly maxAttempts: number;
  private readonly leaseMs: number;
  private readonly now: () => number;
  private timer?: NodeJS.Timeout;
  private draining?: Promise<number>;

  constructor(
    private readonly transport: Mailer,
    private readonly store: OutboxStore,
    private readonly logger?: Logger,
    private readonly options: OutboxOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 10;
    this.leaseMs = options.leaseMs ?? 2 * 60_000;
    this.now = options.now ?? Date.now;
  }

  /**
   * Queues the email and tries it once now. Never throws for a delivery
   * failure: the email stays queued. Throws only when it cannot be queued
   * either (the BFF database is down too) -- then the caller learns of it.
   */
  async send(mail: Mail): Promise<void> {
    const id = await this.enqueue(mail);
    if (!id) return;
    const [row] = await this.store.claim(1, this.now(), this.leaseMs, id);
    if (row) await this.deliver(row);
  }

  /**
   * Queues the email and returns; delivery starts in the background, one
   * email at a time. For the mail relay, whose sender waits for the answer.
   * Throws when it cannot be queued.
   */
  async queue(mail: Mail): Promise<void> {
    if (!(await this.enqueue(mail))) return;
    void this.drain().catch((error: unknown) => this.logger?.warn?.({ err: error }, "mail outbox drain failed"));
  }

  /** The new row's id, or undefined when the email was queued before. */
  private async enqueue(mail: Mail): Promise<string | undefined> {
    const at = this.now();
    const id = outboxId(mail);
    const headers = mail.dedupeKey && !mail.relayed && !mail.headers?.["Message-ID"]
      ? { ...mail.headers, "Message-ID": `<${id.slice(0, 32)}@outbox.arcus>` }
      : mail.headers;
    const queued = await this.store.enqueue({ id, mail: { ...mail, ...(headers ? { headers } : {}) }, attempts: 0, nextAt: at }, at);
    if (!queued) {
      this.logger?.debug?.({ id }, "email already queued under this key");
      return undefined;
    }
    return id;
  }

  /** Delivers what is due; returns how many were sent. Overlapping calls share one pass. */
  drain(batch = 20): Promise<number> {
    this.draining ??= (async () => {
      let sent = 0;
      for (const row of await this.store.claim(batch, this.now(), this.leaseMs)) {
        if (await this.deliver(row)) sent += 1;
      }
      return sent;
    })().finally(() => {
      this.draining = undefined;
    });
    return this.draining;
  }

  stats(): Promise<OutboxStats> {
    return this.store.stats(this.now());
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(
      () => void this.drain().catch((error: unknown) => this.logger?.warn?.({ err: error }, "mail outbox drain failed")),
      this.options.intervalMs ?? 30_000,
    );
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async deliver(row: OutboxRow): Promise<boolean> {
    const { dedupeKey: _key, ...mail } = row.mail;
    try {
      await this.transport.send(mail);
      await this.store.sent(row.id, this.now());
      return true;
    } catch (error) {
      const attempts = row.attempts + 1;
      const setAside = attempts >= this.maxAttempts;
      const message = error instanceof Error ? error.message : String(error);
      await this.store.retry(row.id, attempts, this.now() + backoff(attempts), message, setAside);
      const log = { id: row.id, attempts, err: message };
      if (setAside) this.logger?.error?.(log, "email set aside after repeated delivery failures");
      else this.logger?.warn?.(log, "email delivery failed; queued for retry");
      return false;
    }
  }
}
