import type { Pool } from "mysql2/promise";

/**
 * What the intake remembers about each email, by Message-ID (HA-08): kept in
 * the BFF database, so a restart, a second BFF instance or a mailbox that
 * delivers a message twice never files it twice.
 *
 * Before an incident is written its message is claimed with a lease: one
 * instance holds it, another that reads the same mailbox at the same moment
 * leaves it alone. A claim that was never completed ("in doubt": the process
 * stopped, or the write timed out) is taken again once its lease runs out,
 * and the next run checks the engine for what may already have been written
 * before writing anything (see MailIntakeService).
 */
export interface MailRecord {
  messageId: string;
  state: "claimed" | "done";
  /** Until when the claim is held (ms); 0 when released. */
  leaseUntil: number;
  /** Failed runs so far; the message is set aside at the limit. */
  attempts: number;
  /** What the last claim was going to do: "create", or "update:<incident id>". */
  intent?: string;
  action?: string;
  ref?: string;
}

export interface ProcessedMailStore {
  get(messageId: string): Promise<MailRecord | undefined>;
  /** Takes the message for `leaseMs`; false when it is done or another instance holds it. */
  claim(messageId: string, intent: string, at: number, leaseMs: number): Promise<boolean>;
  done(messageId: string, action: string, ref?: string): Promise<void>;
  /** A failed attempt: counted, and the lease released; the intent stays, to be checked next time. */
  failed(messageId: string): Promise<number>;
  ready(): Promise<void>;
}

/** Keeps at most `cap` messages: tests and a single development BFF. */
export class MemoryProcessedMailStore implements ProcessedMailStore {
  private readonly rows = new Map<string, MailRecord>();
  constructor(private readonly cap = 5_000) {}

  async ready(): Promise<void> {}

  async get(messageId: string): Promise<MailRecord | undefined> {
    const r = this.rows.get(messageId);
    return r ? { ...r } : undefined;
  }

  async claim(messageId: string, intent: string, at: number, leaseMs: number): Promise<boolean> {
    // No await between the check and the write: atomic on one event loop.
    const prev = this.rows.get(messageId);
    if (prev?.state === "done" || (prev && prev.leaseUntil > at)) return false;
    this.rows.set(messageId, { messageId, state: "claimed", leaseUntil: at + leaseMs, attempts: prev?.attempts ?? 0, intent });
    if (this.rows.size > this.cap) this.rows.delete(this.rows.keys().next().value!);
    return true;
  }

  async done(messageId: string, action: string, ref?: string): Promise<void> {
    const prev = this.rows.get(messageId);
    this.rows.set(messageId, {
      messageId,
      state: "done",
      leaseUntil: 0,
      attempts: prev?.attempts ?? 0,
      ...(prev?.intent ? { intent: prev.intent } : {}),
      action,
      ...(ref ? { ref } : {}),
    });
  }

  async failed(messageId: string): Promise<number> {
    const prev = this.rows.get(messageId) ?? { messageId, state: "claimed" as const, leaseUntil: 0, attempts: 0 };
    const attempts = prev.attempts + 1;
    this.rows.set(messageId, { ...prev, leaseUntil: 0, attempts });
    return attempts;
  }
}

/** Table `bff_mail_processed`; rows older than `keepDays` are swept. */
export class MySqlProcessedMailStore implements ProcessedMailStore {
  private init?: Promise<void>;

  constructor(
    private readonly pool: Pick<Pool, "query">,
    private readonly keepDays = 90,
  ) {}

  ready(): Promise<void> {
    this.init ??= (async () => {
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_mail_processed (
           message_hash CHAR(64) NOT NULL PRIMARY KEY,
           message_id VARCHAR(998) NOT NULL,
           state VARCHAR(10) NOT NULL,
           lease_until BIGINT NOT NULL DEFAULT 0,
           attempts INT NOT NULL DEFAULT 0,
           intent VARCHAR(64) NULL,
           action VARCHAR(16) NULL,
           ref VARCHAR(64) NULL,
           updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           KEY by_updated (updated_at)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      );
      await this.pool.query("DELETE FROM bff_mail_processed WHERE updated_at < UTC_TIMESTAMP() - INTERVAL ? DAY", [
        this.keepDays,
      ]);
    })().catch((error: unknown) => {
      this.init = undefined;
      throw error;
    });
    return this.init;
  }

  async get(messageId: string): Promise<MailRecord | undefined> {
    await this.ready();
    const [rows] = await this.pool.query(
      "SELECT message_id, state, lease_until, attempts, intent, action, ref FROM bff_mail_processed WHERE message_hash = SHA2(?, 256)",
      [messageId],
    );
    const r = (rows as Record<string, unknown>[])[0];
    if (!r) return undefined;
    return {
      messageId: String(r["message_id"]),
      state: r["state"] === "done" ? "done" : "claimed",
      leaseUntil: Number(r["lease_until"]),
      attempts: Number(r["attempts"]),
      ...(r["intent"] ? { intent: String(r["intent"]) } : {}),
      ...(r["action"] ? { action: String(r["action"]) } : {}),
      ...(r["ref"] ? { ref: String(r["ref"]) } : {}),
    };
  }

  async claim(messageId: string, intent: string, at: number, leaseMs: number): Promise<boolean> {
    await this.ready();
    const [inserted] = await this.pool.query(
      `INSERT IGNORE INTO bff_mail_processed (message_hash, message_id, state, lease_until, intent)
       VALUES (SHA2(?, 256), ?, 'claimed', ?, ?)`,
      [messageId, messageId.slice(0, 998), at + leaseMs, intent.slice(0, 64)],
    );
    if (Number((inserted as { affectedRows?: number }).affectedRows ?? 0) > 0) return true;
    // One UPDATE takes an expired claim: InnoDB re-checks the WHERE on the locked row.
    const [updated] = await this.pool.query(
      `UPDATE bff_mail_processed SET lease_until = ?, intent = ?
       WHERE message_hash = SHA2(?, 256) AND state <> 'done' AND lease_until <= ?`,
      [at + leaseMs, intent.slice(0, 64), messageId, at],
    );
    return Number((updated as { affectedRows?: number }).affectedRows ?? 0) > 0;
  }

  async done(messageId: string, action: string, ref?: string): Promise<void> {
    await this.ready();
    await this.pool.query(
      `INSERT INTO bff_mail_processed (message_hash, message_id, state, action, ref)
       VALUES (SHA2(?, 256), ?, 'done', ?, ?)
       ON DUPLICATE KEY UPDATE state = 'done', lease_until = 0, action = VALUES(action), ref = VALUES(ref)`,
      [messageId, messageId.slice(0, 998), action, ref ?? null],
    );
  }

  async failed(messageId: string): Promise<number> {
    await this.ready();
    await this.pool.query(
      `INSERT INTO bff_mail_processed (message_hash, message_id, state, attempts)
       VALUES (SHA2(?, 256), ?, 'claimed', 1)
       ON DUPLICATE KEY UPDATE attempts = attempts + 1, lease_until = 0`,
      [messageId, messageId.slice(0, 998)],
    );
    return (await this.get(messageId))?.attempts ?? 1;
  }
}
