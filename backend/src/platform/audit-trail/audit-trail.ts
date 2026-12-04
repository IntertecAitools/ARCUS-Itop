import { createHash, createHmac } from "node:crypto";

import type { Logger } from "../../itop/client.js";
import type { SqlPool } from "../auth/session.mysql.js";

/**
 * The tamper-evident audit trail (SEC-15, AI-05).
 *
 * Every entry carries the hash of the one before it, and its own hash covers
 * its content and that link. Changing, removing or reordering any entry
 * breaks the chain from that point on, and `verify` names the first entry
 * that no longer matches. With AUDIT_TRAIL_KEY set the hashes are HMACs: a
 * person with write access to the database but not the key cannot rebuild a
 * consistent chain after editing it.
 *
 * What goes in: sign-ins (mirrored from the sign-in audit), administrator
 * changes, permission changes, data exports, and every AI request with its
 * user, request fingerprint, tools and result.
 */

export type AuditCategory = "sign_in" | "admin" | "permission" | "export" | "ai";
export type AuditOutcome = "ok" | "refused" | "error";

export interface AuditInput {
  category: AuditCategory;
  /** What happened: "PATCH /api/admin/users/:id", "rca_draft", "sign_in"... */
  action: string;
  /** The login that did it; "(anonymous)" when nobody was signed in. */
  actor: string;
  tenant?: string;
  /** What it was done to: a path, a record reference. */
  target?: string;
  outcome: AuditOutcome;
  address?: string;
  /** Small and free of secrets and ticket text. */
  detail?: Record<string, unknown>;
}

export interface AuditEntry extends AuditInput {
  seq: number;
  at: number;
  /** The previous entry's hash; GENESIS for the first. */
  prev: string;
  hash: string;
}

export const GENESIS = "0".repeat(64);

export interface VerifyResult {
  ok: boolean;
  /** Entries checked. */
  checked: number;
  /** The last entry checked (the head, when ok). */
  lastSeq?: number;
  /** The first entry that does not match, and why. */
  brokenAt?: number;
  reason?: string;
}

/** JSON with keys sorted at every level, so the same entry always hashes the same. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>)
    .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
}

export function hashEntry(entry: Omit<AuditEntry, "hash">, key?: string): string {
  const text = `${entry.prev}\n${canonical(entry)}`;
  return key ? createHmac("sha256", key).update(text).digest("hex") : createHash("sha256").update(text).digest("hex");
}

/**
 * Checks entries in sequence order. `anchor` is the hash the first one must
 * point at (GENESIS when the list starts at seq 1).
 */
export function verifyEntries(entries: Iterable<AuditEntry>, key?: string, anchor?: { seq: number; hash: string }): VerifyResult {
  let prevHash = anchor?.hash;
  let prevSeq = anchor?.seq;
  let checked = 0;
  let lastSeq: number | undefined;
  for (const entry of entries) {
    if (prevSeq === undefined) {
      if (entry.seq === 1 && entry.prev !== GENESIS) return { ok: false, checked, brokenAt: 1, reason: "the first entry does not start the chain" };
      prevHash = entry.seq === 1 ? GENESIS : entry.prev;
    } else if (entry.seq !== prevSeq + 1) {
      return { ok: false, checked, brokenAt: prevSeq + 1, reason: `entry ${prevSeq + 1} is missing` };
    }
    if (entry.prev !== prevHash) return { ok: false, checked, brokenAt: entry.seq, reason: "it does not point at the entry before it" };
    const { hash, ...rest } = entry;
    if (hashEntry(rest, key) !== hash) return { ok: false, checked, brokenAt: entry.seq, reason: "its content was changed" };
    prevHash = hash;
    prevSeq = entry.seq;
    lastSeq = entry.seq;
    checked += 1;
  }
  return { ok: true, checked, ...(lastSeq !== undefined ? { lastSeq } : {}) };
}

export interface AuditListOptions {
  limit: number;
  /** Entries before this sequence number (paging back). */
  before?: number;
  category?: AuditCategory;
  tenant?: string;
}

export interface AuditTrail {
  record(input: AuditInput): Promise<AuditEntry>;
  /** Newest first. */
  list(options: AuditListOptions): Promise<AuditEntry[]>;
  verify(): Promise<VerifyResult>;
  ready(): Promise<void>;
}

/** Strips anything too long or empty before it is hashed and stored. */
function clean(input: AuditInput): AuditInput {
  return {
    category: input.category,
    action: input.action.slice(0, 200),
    actor: (input.actor || "(anonymous)").slice(0, 255),
    ...(input.tenant ? { tenant: input.tenant.slice(0, 64) } : {}),
    ...(input.target ? { target: input.target.slice(0, 500) } : {}),
    outcome: input.outcome,
    ...(input.address ? { address: input.address.slice(0, 64) } : {}),
    ...(input.detail && Object.keys(input.detail).length ? { detail: input.detail } : {}),
  };
}

/** One write at a time per process: each entry needs the hash of the last. */
class Serial {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.tail.then(task, task);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

/** How many entries the memory trail keeps; verify starts from the oldest kept. */
const MEMORY_LIMIT = 50_000;

export class MemoryAuditTrail implements AuditTrail {
  /** Exposed for tests that tamper with it. */
  readonly entries: AuditEntry[] = [];
  private anchor?: { seq: number; hash: string };
  private readonly serial = new Serial();

  constructor(
    private readonly key?: string,
    private readonly log?: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  async ready(): Promise<void> {}

  record(input: AuditInput): Promise<AuditEntry> {
    return this.serial.run(async () => {
      const last = this.entries[this.entries.length - 1];
      const base = { ...clean(input), seq: (last?.seq ?? this.anchor?.seq ?? 0) + 1, at: this.now(), prev: last?.hash ?? this.anchor?.hash ?? GENESIS };
      const entry = { ...base, hash: hashEntry(base, this.key) };
      this.entries.push(entry);
      if (this.entries.length > MEMORY_LIMIT) {
        const dropped = this.entries.shift()!;
        this.anchor = { seq: dropped.seq, hash: dropped.hash };
      }
      this.log?.info?.({ audit_trail: true, seq: entry.seq, category: entry.category, action: entry.action, actor: entry.actor, outcome: entry.outcome }, "audit trail");
      return entry;
    });
  }

  async list(options: AuditListOptions): Promise<AuditEntry[]> {
    return this.entries
      .filter(
        (e) =>
          (options.before === undefined || e.seq < options.before) &&
          (!options.category || e.category === options.category) &&
          (!options.tenant || e.tenant === options.tenant),
      )
      .reverse()
      .slice(0, options.limit);
  }

  async verify(): Promise<VerifyResult> {
    return verifyEntries(this.entries, this.key, this.anchor);
  }
}

const TABLE = `
  CREATE TABLE IF NOT EXISTS bff_audit_trail (
    seq      BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    at       BIGINT          NOT NULL,
    category VARCHAR(20)     NOT NULL,
    action   VARCHAR(200)    NOT NULL,
    actor    VARCHAR(255)    NOT NULL,
    tenant   VARCHAR(64)     NULL,
    target   VARCHAR(500)    NULL,
    outcome  VARCHAR(10)     NOT NULL,
    address  VARCHAR(64)     NULL,
    detail   TEXT            NULL,
    prev     CHAR(64)        NOT NULL,
    hash     CHAR(64)        NOT NULL,
    KEY idx_at (at),
    KEY idx_category (category, seq),
    KEY idx_tenant (tenant, seq)
  ) ENGINE=InnoDB`;

interface Row {
  seq: number | string;
  at: number | string;
  category: AuditCategory;
  action: string;
  actor: string;
  tenant: string | null;
  target: string | null;
  outcome: AuditOutcome;
  address: string | null;
  detail: string | null;
  prev: string;
  hash: string;
}

const COLUMNS = "seq, at, category, action, actor, tenant, target, outcome, address, detail, prev, hash";

export function fromRow(r: Row): AuditEntry {
  return {
    category: r.category,
    action: r.action,
    actor: r.actor,
    ...(r.tenant !== null ? { tenant: r.tenant } : {}),
    ...(r.target !== null ? { target: r.target } : {}),
    outcome: r.outcome,
    ...(r.address !== null ? { address: r.address } : {}),
    ...(r.detail !== null ? { detail: JSON.parse(r.detail) as Record<string, unknown> } : {}),
    seq: Number(r.seq),
    at: Number(r.at),
    prev: r.prev,
    hash: r.hash,
  };
}

/**
 * The trail in the BFF database, shared by every instance. Two instances
 * appending at once both pick the same next seq; the primary key refuses
 * the second, which reads the head again and retries. Never pruned or updated.
 */
export class MySqlAuditTrail implements AuditTrail {
  private initialised?: Promise<void>;
  private readonly serial = new Serial();

  constructor(
    private readonly pool: SqlPool,
    private readonly key?: string,
    private readonly log?: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  ready(): Promise<void> {
    this.initialised ??= this.pool.query(TABLE).then(() => undefined);
    return this.initialised;
  }

  record(input: AuditInput): Promise<AuditEntry> {
    return this.serial.run(async () => {
      await this.ready();
      const cleaned = clean(input);
      for (let attempt = 0; ; attempt += 1) {
        const [rows] = await this.pool.query("SELECT seq, hash FROM bff_audit_trail ORDER BY seq DESC LIMIT 1");
        const head = (rows as Array<{ seq: number | string; hash: string }>)[0];
        const base = { ...cleaned, seq: head ? Number(head.seq) + 1 : 1, at: this.now(), prev: head?.hash ?? GENESIS };
        const entry = { ...base, hash: hashEntry(base, this.key) };
        try {
          await this.pool.query(`INSERT INTO bff_audit_trail (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
            entry.seq,
            entry.at,
            entry.category,
            entry.action,
            entry.actor,
            entry.tenant ?? null,
            entry.target ?? null,
            entry.outcome,
            entry.address ?? null,
            entry.detail ? JSON.stringify(entry.detail) : null,
            entry.prev,
            entry.hash,
          ]);
          this.log?.info?.({ audit_trail: true, seq: entry.seq, category: entry.category, action: entry.action, actor: entry.actor, outcome: entry.outcome }, "audit trail");
          return entry;
        } catch (error) {
          if ((error as { code?: string }).code !== "ER_DUP_ENTRY" || attempt >= 20) throw error;
        }
      }
    });
  }

  async list(options: AuditListOptions): Promise<AuditEntry[]> {
    await this.ready();
    const where: string[] = [];
    const values: unknown[] = [];
    if (options.before !== undefined) {
      where.push("seq < ?");
      values.push(options.before);
    }
    if (options.category) {
      where.push("category = ?");
      values.push(options.category);
    }
    if (options.tenant) {
      where.push("tenant = ?");
      values.push(options.tenant);
    }
    const [rows] = await this.pool.query(
      `SELECT ${COLUMNS} FROM bff_audit_trail${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY seq DESC LIMIT ?`,
      [...values, options.limit],
    );
    return (rows as Row[]).map(fromRow);
  }

  /** Reads the whole chain in pages of 1,000, oldest first. */
  async verify(): Promise<VerifyResult> {
    await this.ready();
    const pool = this.pool;
    async function* all(): AsyncGenerator<AuditEntry> {
      let after = 0;
      for (;;) {
        const [rows] = await pool.query(`SELECT ${COLUMNS} FROM bff_audit_trail WHERE seq > ? ORDER BY seq LIMIT 1000`, [after]);
        const page = (rows as Row[]).map(fromRow);
        if (!page.length) return;
        yield* page;
        after = page[page.length - 1]!.seq;
      }
    }
    const entries: AuditEntry[] = [];
    for await (const e of all()) entries.push(e);
    return verifyEntries(entries, this.key);
  }
}
