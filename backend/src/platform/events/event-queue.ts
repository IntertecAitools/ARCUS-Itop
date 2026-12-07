import { randomUUID } from "node:crypto";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

/**
 * The durable queue between "an alert arrived" and "the engine has it"
 * (ARC-17). Accepting an event is one INSERT; turning it into an incident is
 * done later by the worker, at the pace its lane allows. A storm of alerts
 * therefore grows this table, not the engine's queue of calls in front of
 * the agents.
 */
export type Severity = "critical" | "major" | "minor" | "warning" | "info" | "ok";

export interface InboundEvent {
  /** The monitoring tool or system that sent it ("zabbix", "prometheus", …). */
  source: string;
  /** What it is about: a host, a service, a CI name. */
  resource?: string;
  /** Short text: "Disk /var 95% full". */
  title: string;
  message?: string;
  severity: Severity;
  /**
   * The sender's own correlation key, when it has one (an alert fingerprint).
   * Without it: source + resource + the title with its numbers taken out.
   */
  key?: string;
  /** When it happened, ISO 8601; defaults to when it was received. */
  occurredAt?: string;
}

export interface QueuedEvent extends InboundEvent {
  id: string;
  key: string;
  receivedAt: string;
  occurredAt: string;
  attempts: number;
}

/** The incident a correlation key currently feeds. */
export interface Correlation {
  key: string;
  incidentId: string;
  ref: string;
  firstSeen: string;
  lastSeen: string;
  count: number;
  /** When the last event of the key reported the fault cleared ("ok"); absent while it is open. */
  clearedAt?: string;
  /** What the monitoring tool called it, for the event console. */
  title?: string;
}

export interface QueueStats {
  depth: number;
  /** Events claimed by a worker and not yet done. */
  inFlight: number;
  /** Seconds the oldest waiting event has waited. */
  oldestAgeSeconds: number;
  /** Set aside after too many failures. */
  failed: number;
}

export interface EventQueue {
  /** Adds events; they are safe once this resolves. */
  enqueue(events: QueuedEvent[]): Promise<void>;
  /** Up to `n` waiting events, oldest first, claimed for `leaseMs` (another worker skips them). */
  claim(n: number, leaseMs: number): Promise<QueuedEvent[]>;
  /** Done: removed. */
  ack(ids: string[]): Promise<void>;
  /** Failed: back in the queue, or set aside once `attempts` reaches `maxAttempts`. */
  retry(ids: string[], maxAttempts: number): Promise<void>;
  stats(): Promise<QueueStats>;
  correlation(key: string): Promise<Correlation | undefined>;
  saveCorrelation(c: Correlation): Promise<void>;
  /** The most recently seen correlations, newest first: the event console. */
  recentCorrelations(limit: number): Promise<Correlation[]>;
  ready(): Promise<void>;
}

export const newEventId = (): string => randomUUID();

/** For tests and a single development BFF: lost on restart, so not durable. */
export class MemoryEventQueue implements EventQueue {
  private readonly waiting: QueuedEvent[] = [];
  private readonly leased = new Map<string, { event: QueuedEvent; until: number }>();
  private readonly correlations = new Map<string, Correlation>();
  private failedCount = 0;

  async ready(): Promise<void> {}

  async enqueue(events: QueuedEvent[]): Promise<void> {
    this.waiting.push(...events.map((e) => ({ ...e })));
  }

  async claim(n: number, leaseMs: number): Promise<QueuedEvent[]> {
    const now = Date.now();
    // Leases that ran out go back first: their worker died.
    for (const [id, l] of this.leased) {
      if (l.until <= now) {
        this.leased.delete(id);
        this.waiting.unshift(l.event);
      }
    }
    const out = this.waiting.splice(0, n);
    for (const e of out) this.leased.set(e.id, { event: e, until: now + leaseMs });
    return out.map((e) => ({ ...e }));
  }

  async ack(ids: string[]): Promise<void> {
    for (const id of ids) this.leased.delete(id);
  }

  async retry(ids: string[], maxAttempts: number): Promise<void> {
    for (const id of ids) {
      const l = this.leased.get(id);
      if (!l) continue;
      this.leased.delete(id);
      const attempts = l.event.attempts + 1;
      if (attempts >= maxAttempts) this.failedCount += 1;
      else this.waiting.push({ ...l.event, attempts });
    }
  }

  async stats(): Promise<QueueStats> {
    const oldest = this.waiting[0];
    return {
      depth: this.waiting.length,
      inFlight: this.leased.size,
      oldestAgeSeconds: oldest ? Math.max(0, Math.round((Date.now() - Date.parse(oldest.receivedAt)) / 1000)) : 0,
      failed: this.failedCount,
    };
  }

  async correlation(key: string): Promise<Correlation | undefined> {
    const c = this.correlations.get(key);
    return c ? { ...c } : undefined;
  }

  async saveCorrelation(c: Correlation): Promise<void> {
    this.correlations.set(c.key, { ...c });
  }

  async recentCorrelations(limit: number): Promise<Correlation[]> {
    return [...this.correlations.values()]
      .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  }
}

/** Times are stored as UTC wall-clock text and read back formatted as UTC (never through the driver's local zone). */
const iso = (v: unknown) => new Date(String(v)).toISOString();
const sqlTime = (isoText: string) => isoText.replace("T", " ").replace("Z", "").slice(0, 23);

/**
 * In the BFF's database (tables bff_event_queue, bff_event_correlation):
 * durable, and shared by every BFF pod. A claim is one UPDATE with a
 * token, so two workers never take the same event.
 */
export class MySqlEventQueue implements EventQueue {
  private init?: Promise<void>;

  constructor(private readonly pool: Pool) {}

  ready(): Promise<void> {
    this.init ??= (async () => {
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_event_queue (
           id CHAR(36) NOT NULL PRIMARY KEY,
           corr_key VARCHAR(255) NOT NULL,
           body TEXT NOT NULL,
           received_at DATETIME(3) NOT NULL,
           lease_until DATETIME(3) NULL,
           claim_token CHAR(36) NULL,
           attempts INT NOT NULL DEFAULT 0,
           failed TINYINT NOT NULL DEFAULT 0,
           KEY waiting (failed, received_at),
           KEY claimed (claim_token)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      );
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_event_correlation (
           corr_key VARCHAR(255) NOT NULL PRIMARY KEY,
           incident_id VARCHAR(32) NOT NULL,
           ref VARCHAR(64) NOT NULL,
           first_seen DATETIME(3) NOT NULL,
           last_seen DATETIME(3) NOT NULL,
           event_count INT NOT NULL
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      );
      // Columns added later (event console): a table made before them gets them here.
      for (const column of ["cleared_at DATETIME(3) NULL", "title VARCHAR(255) NULL"]) {
        try {
          await this.pool.query(`ALTER TABLE bff_event_correlation ADD COLUMN ${column}`);
        } catch (error) {
          if ((error as { errno?: number }).errno !== 1060) throw error; // ER_DUP_FIELDNAME: already there
        }
      }
    })().catch((error: unknown) => {
      this.init = undefined;
      throw error;
    });
    return this.init;
  }

  async enqueue(events: QueuedEvent[]): Promise<void> {
    if (!events.length) return;
    await this.ready();
    const rows = events.map((e) => [e.id, e.key.slice(0, 255), JSON.stringify(e), sqlTime(e.receivedAt)]);
    await this.pool.query(`INSERT INTO bff_event_queue (id, corr_key, body, received_at) VALUES ?`, [rows]);
  }

  async claim(n: number, leaseMs: number): Promise<QueuedEvent[]> {
    await this.ready();
    // One UPDATE claims the batch: InnoDB re-checks the WHERE on the row's
    // latest version after taking its lock, so two workers can never both
    // claim an event. (A SELECT ... FOR UPDATE SKIP LOCKED first version
    // handed the same event to two workers in the MySQL 8.0.46 test.)
    const token = randomUUID();
    await this.pool.query(
      `UPDATE bff_event_queue SET lease_until = UTC_TIMESTAMP(3) + INTERVAL ? MICROSECOND, claim_token = ?
        WHERE failed = 0 AND (lease_until IS NULL OR lease_until < UTC_TIMESTAMP(3))
        ORDER BY received_at LIMIT ?`,
      [leaseMs * 1000, token, n],
    );
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT body, attempts FROM bff_event_queue WHERE claim_token = ? ORDER BY received_at`,
      [token],
    );
    return rows.map((r) => ({ ...(JSON.parse(String(r["body"])) as QueuedEvent), attempts: Number(r["attempts"]) }));
  }

  async ack(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.pool.query(`DELETE FROM bff_event_queue WHERE id IN (?)`, [ids]);
  }

  async retry(ids: string[], maxAttempts: number): Promise<void> {
    if (!ids.length) return;
    await this.pool.query(
      `UPDATE bff_event_queue SET attempts = attempts + 1, lease_until = NULL,
              failed = IF(attempts + 1 >= ?, 1, 0) WHERE id IN (?)`,
      [maxAttempts, ids],
    );
  }

  async stats(): Promise<QueueStats> {
    await this.ready();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         SUM(failed = 0 AND (lease_until IS NULL OR lease_until < UTC_TIMESTAMP(3))) AS depth,
         SUM(failed = 0 AND lease_until >= UTC_TIMESTAMP(3)) AS in_flight,
         SUM(failed = 1) AS failed,
         TIMESTAMPDIFF(SECOND, MIN(IF(failed = 0, received_at, NULL)), UTC_TIMESTAMP(3)) AS oldest
       FROM bff_event_queue`,
    );
    const r: Record<string, unknown> = rows[0] ?? {};
    return {
      depth: Number(r["depth"] ?? 0),
      inFlight: Number(r["in_flight"] ?? 0),
      failed: Number(r["failed"] ?? 0),
      oldestAgeSeconds: Math.max(0, Number(r["oldest"] ?? 0)),
    };
  }

  private static readonly COLUMNS = `corr_key, incident_id, ref, event_count, title,
              CONCAT(DATE_FORMAT(first_seen, '%Y-%m-%dT%H:%i:%s.%f'), 'Z') AS first_seen,
              CONCAT(DATE_FORMAT(last_seen, '%Y-%m-%dT%H:%i:%s.%f'), 'Z') AS last_seen,
              CONCAT(DATE_FORMAT(cleared_at, '%Y-%m-%dT%H:%i:%s.%f'), 'Z') AS cleared_at`;

  private static row(r: RowDataPacket): Correlation {
    return {
      key: String(r["corr_key"]),
      incidentId: String(r["incident_id"]),
      ref: String(r["ref"]),
      firstSeen: iso(r["first_seen"]),
      lastSeen: iso(r["last_seen"]),
      count: Number(r["event_count"]),
      ...(r["cleared_at"] ? { clearedAt: iso(r["cleared_at"]) } : {}),
      ...(r["title"] ? { title: String(r["title"]) } : {}),
    };
  }

  async correlation(key: string): Promise<Correlation | undefined> {
    await this.ready();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ${MySqlEventQueue.COLUMNS} FROM bff_event_correlation WHERE corr_key = ?`,
      [key],
    );
    return rows[0] ? MySqlEventQueue.row(rows[0]) : undefined;
  }

  async recentCorrelations(limit: number): Promise<Correlation[]> {
    await this.ready();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ${MySqlEventQueue.COLUMNS} FROM bff_event_correlation ORDER BY last_seen DESC LIMIT ?`,
      [Math.max(1, Math.min(500, Math.floor(limit)))],
    );
    return rows.map((r) => MySqlEventQueue.row(r));
  }

  async saveCorrelation(c: Correlation): Promise<void> {
    await this.pool.query<ResultSetHeader>(
      `INSERT INTO bff_event_correlation (corr_key, incident_id, ref, first_seen, last_seen, event_count, cleared_at, title)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE incident_id = VALUES(incident_id), ref = VALUES(ref),
         first_seen = VALUES(first_seen), last_seen = VALUES(last_seen), event_count = VALUES(event_count),
         cleared_at = VALUES(cleared_at), title = COALESCE(VALUES(title), title)`,
      [
        c.key.slice(0, 255),
        c.incidentId,
        c.ref,
        sqlTime(c.firstSeen),
        sqlTime(c.lastSeen),
        c.count,
        c.clearedAt ? sqlTime(c.clearedAt) : null,
        c.title?.slice(0, 255) ?? null,
      ],
    );
  }
}
