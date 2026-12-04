import { randomUUID } from "node:crypto";

import type { Pool, RowDataPacket } from "mysql2/promise";

import { AppError } from "../../core/errors.js";

/**
 * Just-in-time staff access to customer data (DPP-11).
 *
 * With STAFF_ACCESS=jit, a platform operator (PLATFORM_LOGINS) on a
 * customer's site sees nothing of that customer until they hold a grant:
 *
 *   1. they ask for it, naming the tenant, a reason (a ticket or incident
 *      reference) and how long, at most STAFF_ACCESS_MAX_HOURS;
 *   2. another platform operator approves it -- never the one who asked;
 *   3. it is active from approval until it expires, or until either of them
 *      revokes it;
 *   4. every API request made under it is logged (`staff_access_use`), and
 *      the grant itself -- who asked, why, who approved, when, until when --
 *      stays in the store as the record.
 *
 * With STAFF_ACCESS=open (the default, as before), operators reach every
 * tenant's site without a grant.
 */

export type GrantStatus = "pending" | "approved" | "denied" | "revoked";

export interface StaffAccessGrant {
  id: string;
  tenantId: string;
  login: string;
  reason: string;
  hours: number;
  status: GrantStatus;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  /** Set on approval: approval time + hours. */
  expiresAt?: string;
  revokedBy?: string;
  revokedAt?: string;
}

export interface StaffAccessConfig {
  /** "jit": grants required. "open": operators reach every tenant (default). */
  mode: "open" | "jit";
  maxHours: number;
}

export interface StaffAccessStore {
  save(grant: StaffAccessGrant): Promise<void>;
  get(id: string): Promise<StaffAccessGrant | undefined>;
  /** Most recent first. */
  list(limit: number): Promise<StaffAccessGrant[]>;
  /** Approved grants of this login on this tenant (the caller checks expiry). */
  approved(tenantId: string, login: string): Promise<StaffAccessGrant[]>;
}

export class MemoryStaffAccessStore implements StaffAccessStore {
  private readonly rows = new Map<string, StaffAccessGrant>();
  async save(grant: StaffAccessGrant): Promise<void> {
    this.rows.set(grant.id, { ...grant });
  }
  async get(id: string): Promise<StaffAccessGrant | undefined> {
    const row = this.rows.get(id);
    return row ? { ...row } : undefined;
  }
  async list(limit: number): Promise<StaffAccessGrant[]> {
    return [...this.rows.values()]
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .slice(0, limit)
      .map((g) => ({ ...g }));
  }
  async approved(tenantId: string, login: string): Promise<StaffAccessGrant[]> {
    return [...this.rows.values()].filter(
      (g) => g.tenantId === tenantId && g.login === login && g.status === "approved",
    );
  }
}

/** Table `bff_staff_access_grants` in the BFF's own database, created on first use. Rows are never deleted. */
export class MySqlStaffAccessStore implements StaffAccessStore {
  private ready?: Promise<void>;
  constructor(private readonly pool: Pool) {}

  private init(): Promise<void> {
    this.ready ??= this.pool
      .query(
        `CREATE TABLE IF NOT EXISTS bff_staff_access_grants (
           id CHAR(36) NOT NULL,
           tenant_id VARCHAR(64) NOT NULL,
           login VARCHAR(255) NOT NULL,
           status VARCHAR(16) NOT NULL,
           requested_at VARCHAR(32) NOT NULL,
           expires_at VARCHAR(32) NULL,
           doc TEXT NOT NULL,
           PRIMARY KEY (id),
           KEY by_holder (tenant_id, login, status),
           KEY by_time (requested_at)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      )
      .then(() => undefined)
      .catch((error: unknown) => {
        this.ready = undefined;
        throw error;
      });
    return this.ready;
  }

  private static parse(rows: RowDataPacket[]): StaffAccessGrant[] {
    return rows.map((row) => JSON.parse(String(row["doc"])) as StaffAccessGrant);
  }

  async save(grant: StaffAccessGrant): Promise<void> {
    await this.init();
    await this.pool.query(
      `INSERT INTO bff_staff_access_grants (id, tenant_id, login, status, requested_at, expires_at, doc)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), expires_at = VALUES(expires_at), doc = VALUES(doc)`,
      [grant.id, grant.tenantId, grant.login, grant.status, grant.requestedAt, grant.expiresAt ?? null, JSON.stringify(grant)],
    );
  }

  async get(id: string): Promise<StaffAccessGrant | undefined> {
    await this.init();
    const [rows] = await this.pool.query<RowDataPacket[]>("SELECT doc FROM bff_staff_access_grants WHERE id = ?", [id]);
    return MySqlStaffAccessStore.parse(rows)[0];
  }

  async list(limit: number): Promise<StaffAccessGrant[]> {
    await this.init();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      "SELECT doc FROM bff_staff_access_grants ORDER BY requested_at DESC LIMIT ?",
      [limit],
    );
    return MySqlStaffAccessStore.parse(rows);
  }

  async approved(tenantId: string, login: string): Promise<StaffAccessGrant[]> {
    await this.init();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      "SELECT doc FROM bff_staff_access_grants WHERE tenant_id = ? AND login = ? AND status = 'approved'",
      [tenantId, login],
    );
    return MySqlStaffAccessStore.parse(rows);
  }
}

export interface AuditLog {
  info(obj: unknown, msg?: string): void;
}

const REASON_MIN = 10;

export class StaffAccessService {
  constructor(
    readonly config: StaffAccessConfig,
    private readonly store: StaffAccessStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get required(): boolean {
    return this.config.mode === "jit";
  }

  /** The grant that lets this login into this tenant now, if any. */
  async activeGrant(tenantId: string, login: string): Promise<StaffAccessGrant | undefined> {
    const at = this.now().toISOString();
    const grants = await this.store.approved(tenantId, login.toLowerCase());
    return grants.find((g) => g.expiresAt !== undefined && g.expiresAt > at);
  }

  list(limit = 200): Promise<StaffAccessGrant[]> {
    return this.store.list(limit);
  }

  async request(
    input: { tenantId: string; reason: string; hours: number },
    login: string,
    tenantExists: (id: string) => Promise<boolean>,
    log: AuditLog,
  ): Promise<StaffAccessGrant> {
    const reason = input.reason.trim();
    if (reason.length < REASON_MIN) {
      throw new AppError("bad_request", `Give a reason of at least ${REASON_MIN} characters, e.g. the ticket you are working on.`);
    }
    if (!Number.isInteger(input.hours) || input.hours < 1 || input.hours > this.config.maxHours) {
      throw new AppError("bad_request", `Access can last 1 to ${this.config.maxHours} hours.`);
    }
    if (!(await tenantExists(input.tenantId))) throw new AppError("not_found", "There is no such customer.");
    const grant: StaffAccessGrant = {
      id: randomUUID(),
      tenantId: input.tenantId,
      login: login.toLowerCase(),
      reason,
      hours: input.hours,
      status: "pending",
      requestedAt: this.now().toISOString(),
    };
    await this.store.save(grant);
    log.info({ event: "staff_access_requested", grant }, "Staff access requested");
    return grant;
  }

  private async load(id: string): Promise<StaffAccessGrant> {
    const grant = await this.store.get(id);
    if (!grant) throw new AppError("not_found", "There is no such access request.");
    return grant;
  }

  async decide(id: string, approve: boolean, approver: string, log: AuditLog): Promise<StaffAccessGrant> {
    const grant = await this.load(id);
    if (grant.status !== "pending") throw new AppError("conflict", `This request is already ${grant.status}.`);
    const who = approver.toLowerCase();
    if (who === grant.login) throw new AppError("forbidden", "Someone else has to approve your own access request.");
    const at = this.now();
    grant.status = approve ? "approved" : "denied";
    grant.decidedBy = who;
    grant.decidedAt = at.toISOString();
    if (approve) grant.expiresAt = new Date(at.getTime() + grant.hours * 3_600_000).toISOString();
    await this.store.save(grant);
    log.info({ event: approve ? "staff_access_approved" : "staff_access_denied", grant }, `Staff access ${grant.status}`);
    return grant;
  }

  async revoke(id: string, by: string, log: AuditLog): Promise<StaffAccessGrant> {
    const grant = await this.load(id);
    if (grant.status !== "approved" && grant.status !== "pending") {
      throw new AppError("conflict", `This request is already ${grant.status}.`);
    }
    grant.status = "revoked";
    grant.revokedBy = by.toLowerCase();
    grant.revokedAt = this.now().toISOString();
    await this.store.save(grant);
    log.info({ event: "staff_access_revoked", grant }, "Staff access revoked");
    return grant;
  }
}
