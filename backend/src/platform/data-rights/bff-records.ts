import type { SqlPool } from "../auth/session.mysql.js";

/**
 * What the BFF itself keeps about people and customers, in its own database
 * (SESSION_STORE=mysql), next to iTop's records: the sign-in log, sessions,
 * authenticator enrolments, preferences, drafts, worklogs, kept documents,
 * import reports, licence events.
 *
 * One place that knows which table holds what, so the three data-rights
 * jobs -- retention (BKP-12), a person's data (DPP-10) and a customer's
 * export and deletion (BKP-13/14) -- cannot each miss a different table.
 * A table the BFF has not created yet (its feature never used) counts as
 * empty.
 */
export interface BffRecords {
  /** Everything held about these accounts, table by table. Secrets (authenticator keys, session blobs, token hashes) are never included. */
  exportPerson(who: PersonKeys): Promise<Record<string, Record<string, unknown>[]>>;
  /**
   * Deletes what exists only for the person (sessions, preferences,
   * authenticator, reset links, drafts) and pseudonymises the rest (the
   * sign-in log, worklog and document authorship), which other records need
   * to stay whole. Returns the rows touched per table.
   */
  erasePerson(who: PersonKeys, pseudonym: string, dryRun: boolean): Promise<Record<string, number>>;
  /** Rows older than the cutoff in one retention target; deleted unless dryRun. */
  expire(target: BffRetentionTarget, cutoff: Date, dryRun: boolean): Promise<number>;
  /** A tenant's rows in every tenant-keyed table. */
  exportTenant(tenantId: string): Promise<Record<string, Record<string, unknown>[]>>;
  /** Deletes a tenant's rows everywhere, the tenant itself last. */
  deleteTenant(tenantId: string, dryRun: boolean): Promise<Record<string, number>>;
}

export interface PersonKeys {
  userIds: number[];
  logins: string[];
  /** The person's display names, as worklogs and overrides wrote them. */
  names: string[];
}

/** The BFF tables a retention rule can expire. */
export const BFF_RETENTION_TARGETS = ["signInAudit", "importReports", "licenceEvents", "drafts"] as const;
export type BffRetentionTarget = (typeof BFF_RETENTION_TARGETS)[number];

/** How each target's age is stored: epoch milliseconds, an ISO string, or a DATETIME. */
const EXPIRY: Record<BffRetentionTarget, { table: string; column: string; kind: "ms" | "iso" | "datetime" }> = {
  signInAudit: { table: "bff_sign_in_audit", column: "at", kind: "ms" },
  importReports: { table: "bff_import_reports", column: "finished_at", kind: "iso" },
  licenceEvents: { table: "bff_licence_events", column: "at", kind: "datetime" },
  drafts: { table: "bff_drafts", column: "updated_at", kind: "datetime" },
};

/** Tenant-keyed tables, in deletion order (bff_tenants last: its children cascade). */
const TENANT_TABLES: { table: string; column: string }[] = [
  { table: "bff_documents", column: "tenant_id" },
  { table: "bff_import_reports", column: "tenant_id" },
  { table: "bff_drafts", column: "tenant" },
  { table: "bff_priority_overrides", column: "tenant" },
  { table: "bff_worklogs", column: "tenant" },
  { table: "bff_assignment_rules", column: "tenant_id" },
  { table: "bff_change_plan_rules", column: "tenant_id" },
  { table: "bff_licences", column: "scope" },
  { table: "bff_licence_state", column: "scope" },
  { table: "bff_licence_rebind", column: "scope" },
  { table: "bff_usage_daily", column: "scope" },
  { table: "bff_licence_events", column: "scope" },
  { table: "bff_tenant_branding", column: "tenant_id" },
  { table: "bff_tenant_email_domains", column: "tenant_id" },
  { table: "bff_tenant_domains", column: "tenant_id" },
  { table: "bff_tenant_orgs", column: "tenant_id" },
  { table: "bff_tenants", column: "id" },
];

/** Columns never exported: secrets, and blobs only the BFF can read. */
const SECRET_COLUMNS = new Set(["secret", "data_sealed", "report_private_key", "token_hash", "code_hash", "id_hash"]);

const NO_SUCH_TABLE = 1146;

function isMissingTable(error: unknown): boolean {
  return (error as { errno?: number } | null)?.errno === NO_SUCH_TABLE;
}

function placeholders(values: unknown[]): string {
  return values.map(() => "?").join(", ");
}

function cutoffValue(kind: "ms" | "iso" | "datetime", cutoff: Date): unknown {
  if (kind === "ms") return cutoff.getTime();
  if (kind === "iso") return cutoff.toISOString();
  return cutoff;
}

/** The MySQL implementation, over the session pool. */
export class SqlBffRecords implements BffRecords {
  constructor(private readonly pool: SqlPool) {}

  private async rows(sql: string, values: unknown[]): Promise<Record<string, unknown>[]> {
    try {
      const [rows] = await this.pool.query(sql, values);
      return (rows as Record<string, unknown>[]).map((row) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          if (SECRET_COLUMNS.has(k)) continue;
          out[k] = Buffer.isBuffer(v) ? `<${v.length} bytes>` : v;
        }
        return out;
      });
    } catch (error) {
      if (isMissingTable(error)) return [];
      throw error;
    }
  }

  private async count(sql: string, values: unknown[]): Promise<number> {
    const rows = await this.rows(sql, values);
    return Number(rows[0]?.["n"] ?? 0);
  }

  private async write(sql: string, values: unknown[]): Promise<number> {
    try {
      const [result] = await this.pool.query(sql, values);
      return Number((result as { affectedRows?: number }).affectedRows ?? 0);
    } catch (error) {
      if (isMissingTable(error)) return 0;
      throw error;
    }
  }

  async exportPerson(who: PersonKeys): Promise<Record<string, Record<string, unknown>[]>> {
    const out: Record<string, Record<string, unknown>[]> = {};
    const ids = who.userIds;
    const logins = who.logins.map((l) => l.toLowerCase());
    const names = who.names;
    if (ids.length) {
      out["bff_sign_in_audit"] = await this.rows(
        `SELECT at, event, login, user_id, method, address, detail FROM bff_sign_in_audit WHERE user_id IN (${placeholders(ids)})` +
          (logins.length ? ` OR LOWER(login) IN (${placeholders(logins)})` : "") +
          " ORDER BY at",
        [...ids, ...logins],
      );
      out["bff_sessions"] = await this.rows(
        `SELECT user_id, created_at, last_seen FROM bff_sessions WHERE user_id IN (${placeholders(ids)})`,
        ids,
      );
      out["bff_user_prefs"] = await this.rows(`SELECT user_id, language, updated_at FROM bff_user_prefs WHERE user_id IN (${placeholders(ids)})`, ids);
      out["bff_mfa"] = await this.rows(`SELECT user_id, login, enrolled_at FROM bff_mfa WHERE user_id IN (${placeholders(ids)})`, ids);
      out["bff_drafts"] = await this.rows(
        `SELECT tenant, user_id, kind, title, data, created_at, updated_at FROM bff_drafts WHERE user_id IN (${placeholders(ids)})`,
        ids,
      );
      out["bff_worklogs"] = await this.rows(
        `SELECT tenant, class, ticket_ref, agent_name, minutes, note, work_date, created_at FROM bff_worklogs WHERE user_id IN (${placeholders(ids)})`,
        ids,
      );
    } else if (logins.length) {
      out["bff_sign_in_audit"] = await this.rows(
        `SELECT at, event, login, user_id, method, address, detail FROM bff_sign_in_audit WHERE LOWER(login) IN (${placeholders(logins)}) ORDER BY at`,
        logins,
      );
    }
    if (logins.length) {
      out["bff_documents"] = await this.rows(
        `SELECT tenant_id, kind, doc_key, updated_at, updated_by FROM bff_documents WHERE LOWER(updated_by) IN (${placeholders(logins)})` +
          (names.length ? ` OR updated_by IN (${placeholders(names)})` : ""),
        [...logins, ...names],
      );
      out["bff_licence_events"] = await this.rows(
        `SELECT scope, at, type, actor, detail FROM bff_licence_events WHERE LOWER(actor) IN (${placeholders(logins)})`,
        logins,
      );
    }
    if (names.length) {
      out["bff_priority_overrides"] = await this.rows(
        `SELECT tenant, class, ticket_id, priority_from, priority_to, reason, by_name, at FROM bff_priority_overrides WHERE by_name IN (${placeholders(names)})`,
        names,
      );
    }
    return out;
  }

  async erasePerson(who: PersonKeys, pseudonym: string, dryRun: boolean): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    const ids = who.userIds;
    const logins = who.logins.map((l) => l.toLowerCase());
    const names = who.names;
    const run = async (table: string, countSql: string, writeSql: string, values: unknown[], writeValues = values) => {
      out[table] = dryRun ? await this.count(countSql, values) : await this.write(writeSql, writeValues);
    };

    if (ids.length) {
      const inIds = `user_id IN (${placeholders(ids)})`;
      for (const table of ["bff_sessions", "bff_user_prefs", "bff_mfa_recovery", "bff_mfa", "bff_password_resets", "bff_drafts"]) {
        await run(table, `SELECT COUNT(*) AS n FROM ${table} WHERE ${inIds}`, `DELETE FROM ${table} WHERE ${inIds}`, ids);
      }
      await run(
        "bff_worklogs",
        `SELECT COUNT(*) AS n FROM bff_worklogs WHERE ${inIds}`,
        `UPDATE bff_worklogs SET agent_name = ? WHERE ${inIds}`,
        ids,
        [pseudonym, ...ids],
      );
    }
    if (ids.length || logins.length) {
      const where = [
        ...(ids.length ? [`user_id IN (${placeholders(ids)})`] : []),
        ...(logins.length ? [`LOWER(login) IN (${placeholders(logins)})`] : []),
      ].join(" OR ");
      await run(
        "bff_sign_in_audit",
        `SELECT COUNT(*) AS n FROM bff_sign_in_audit WHERE ${where}`,
        `UPDATE bff_sign_in_audit SET login = ?, address = NULL, detail = NULL WHERE ${where}`,
        [...ids, ...logins],
        [pseudonym, ...ids, ...logins],
      );
    }
    if (logins.length) {
      const inLogins = `(${placeholders(logins)})`;
      // Documents name their author by login or by display name.
      const byName = names.length ? ` OR updated_by IN (${placeholders(names)})` : "";
      await run(
        "bff_documents",
        `SELECT COUNT(*) AS n FROM bff_documents WHERE LOWER(updated_by) IN ${inLogins}${byName}`,
        `UPDATE bff_documents SET updated_by = ?, updated_at = updated_at WHERE LOWER(updated_by) IN ${inLogins}${byName}`,
        [...logins, ...names],
        [pseudonym, ...logins, ...names],
      );
      await run(
        "bff_licence_events",
        `SELECT COUNT(*) AS n FROM bff_licence_events WHERE LOWER(actor) IN ${inLogins}`,
        `UPDATE bff_licence_events SET actor = ? WHERE LOWER(actor) IN ${inLogins}`,
        logins,
        [pseudonym, ...logins],
      );
    }
    if (names.length) {
      await run(
        "bff_priority_overrides",
        `SELECT COUNT(*) AS n FROM bff_priority_overrides WHERE by_name IN (${placeholders(names)})`,
        `UPDATE bff_priority_overrides SET by_name = ? WHERE by_name IN (${placeholders(names)})`,
        names,
        [pseudonym, ...names],
      );
    }
    return out;
  }

  async expire(target: BffRetentionTarget, cutoff: Date, dryRun: boolean): Promise<number> {
    const { table, column, kind } = EXPIRY[target];
    const value = cutoffValue(kind, cutoff);
    if (dryRun) return this.count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} < ?`, [value]);
    return this.write(`DELETE FROM ${table} WHERE ${column} < ?`, [value]);
  }

  async exportTenant(tenantId: string): Promise<Record<string, Record<string, unknown>[]>> {
    const out: Record<string, Record<string, unknown>[]> = {};
    for (const { table, column } of TENANT_TABLES) {
      out[table] = await this.rows(`SELECT * FROM ${table} WHERE ${column} = ?`, [tenantId]);
    }
    return out;
  }

  async deleteTenant(tenantId: string, dryRun: boolean): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const { table, column } of TENANT_TABLES) {
      out[table] = dryRun
        ? await this.count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [tenantId])
        : await this.write(`DELETE FROM ${table} WHERE ${column} = ?`, [tenantId]);
    }
    return out;
  }
}

/**
 * SESSION_STORE=memory: the BFF keeps nothing beyond the process, so there
 * is nothing to export, erase or expire (a restart clears it).
 */
export class NoBffRecords implements BffRecords {
  async exportPerson(): Promise<Record<string, Record<string, unknown>[]>> {
    return {};
  }
  async erasePerson(): Promise<Record<string, number>> {
    return {};
  }
  async expire(): Promise<number> {
    return 0;
  }
  async exportTenant(): Promise<Record<string, Record<string, unknown>[]>> {
    return {};
  }
  async deleteTenant(): Promise<Record<string, number>> {
    return {};
  }
}
