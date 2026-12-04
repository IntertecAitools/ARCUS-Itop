import type { ItopClient, Logger } from "../../itop/client.js";
import { parseFoundCount } from "../../itop/normalize.js";
import { BFF_RETENTION_TARGETS, type BffRecords, type BffRetentionTarget } from "./bff-records.js";

/**
 * Retention rules per record type (readiness BKP-12).
 *
 * Two kinds of record, two treatments:
 * - what the BFF keeps itself (the sign-in log, import reports, licence
 *   events, ticket drafts): expired here, by the daily sweep when
 *   RETENTION_SWEEP=on, or by "Run now" / `npm run data -- retention --apply`;
 * - tickets and their attachments, which live in the system of record:
 *   counted here (how many closed tickets are past their period) and
 *   removed only through the contract-end or a deliberate purge, never by a
 *   timer. Deleting business records on a schedule is a decision for each
 *   customer's contract, not a default. docs/operations/data-retention.md.
 *
 * A period of 0 days means "keep for ever".
 */
export interface RetentionPolicy {
  /** Days per BFF target. */
  bff: Record<BffRetentionTarget, number>;
  /** Days after closing that a ticket (and its attachments) is due for removal; reported only. */
  closedTicketsDays: number;
  /** The daily sweep of the BFF targets. */
  sweep: boolean;
}

export const DEFAULT_RETENTION: RetentionPolicy = {
  bff: { signInAudit: 365, importReports: 180, licenceEvents: 0, drafts: 90 },
  closedTicketsDays: 0,
  sweep: false,
};

const ENV_NAMES: Record<BffRetentionTarget, string> = {
  signInAudit: "RETENTION_SIGN_IN_AUDIT_DAYS",
  importReports: "RETENTION_IMPORT_REPORTS_DAYS",
  licenceEvents: "RETENTION_LICENCE_EVENTS_DAYS",
  drafts: "RETENTION_DRAFTS_DAYS",
};

/** The sign-in log is security evidence: shorter than this is refused. */
export const MIN_SIGN_IN_AUDIT_DAYS = 90;

function days(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a whole number of days (0 = keep for ever), got "${raw}".`);
  const value = Number(raw);
  if (value > 36_500) throw new Error(`${name} is more than 100 years.`);
  return value;
}

export function retentionPolicyFromEnv(env: NodeJS.ProcessEnv = process.env): RetentionPolicy {
  const bff = { ...DEFAULT_RETENTION.bff };
  for (const target of BFF_RETENTION_TARGETS) bff[target] = days(env, ENV_NAMES[target], DEFAULT_RETENTION.bff[target]);
  if (bff.signInAudit !== 0 && bff.signInAudit < MIN_SIGN_IN_AUDIT_DAYS) {
    throw new Error(`RETENTION_SIGN_IN_AUDIT_DAYS must be 0 (keep) or at least ${MIN_SIGN_IN_AUDIT_DAYS}.`);
  }
  const sweep = (env["RETENTION_SWEEP"] ?? "off").trim().toLowerCase();
  if (!["on", "off"].includes(sweep)) throw new Error(`RETENTION_SWEEP must be on or off, got "${sweep}".`);
  return {
    bff,
    closedTicketsDays: days(env, "RETENTION_CLOSED_TICKETS_DAYS", DEFAULT_RETENTION.closedTicketsDays),
    sweep: sweep === "on",
  };
}

export interface RetentionRuleReport {
  recordType: string;
  /** Where the records live: the BFF database, or the system of record. */
  store: "platform" | "records";
  /** 0 = kept for ever. */
  days: number;
  /** "expire" = removed by the sweep; "report" = counted, removed only by a decision. */
  action: "expire" | "report" | "keep";
  /** Records past the period (before this run, for a run). */
  due: number;
  /** Removed by this run (0 on a dry run). */
  removed: number;
}

export interface RetentionReport {
  at: string;
  dryRun: boolean;
  rules: RetentionRuleReport[];
}

const LABELS: Record<BffRetentionTarget, string> = {
  signInAudit: "Sign-in log",
  importReports: "Import reports",
  licenceEvents: "Licence events",
  drafts: "Ticket drafts",
};

const DAY_MS = 86_400_000;

export class RetentionService {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly client: ItopClient,
    private readonly records: BffRecords,
    readonly policy: RetentionPolicy,
    private readonly now: () => Date = () => new Date(),
    private readonly log?: Logger,
  ) {}

  /** Counts what is due; removes the BFF's own records past their period unless dryRun. */
  async run(dryRun: boolean): Promise<RetentionReport> {
    const at = this.now();
    const rules: RetentionRuleReport[] = [];
    for (const target of BFF_RETENTION_TARGETS) {
      const keep = this.policy.bff[target];
      if (keep === 0) {
        rules.push({ recordType: LABELS[target], store: "platform", days: 0, action: "keep", due: 0, removed: 0 });
        continue;
      }
      const cutoff = new Date(at.getTime() - keep * DAY_MS);
      const due = await this.records.expire(target, cutoff, true);
      const removed = dryRun || due === 0 ? 0 : await this.records.expire(target, cutoff, false);
      rules.push({ recordType: LABELS[target], store: "platform", days: keep, action: "expire", due, removed });
    }

    const ticketDays = this.policy.closedTicketsDays;
    rules.push({
      recordType: "Closed tickets and their attachments",
      store: "records",
      days: ticketDays,
      action: ticketDays === 0 ? "keep" : "report",
      due: ticketDays === 0 ? 0 : await this.closedTicketsDue(new Date(at.getTime() - ticketDays * DAY_MS)),
      removed: 0,
    });

    const report = { at: at.toISOString(), dryRun, rules };
    if (!dryRun) this.log?.info?.({ retention: report }, "retention: run");
    return report;
  }

  /** Tickets closed before the cutoff, counted (the caller's tenant only, through the tenant guard). */
  async closedTicketsDue(cutoff: Date): Promise<number> {
    const day = cutoff.toISOString().slice(0, 10);
    const result = await this.client.call("core/get", {
      class: "Ticket",
      key: `SELECT Ticket WHERE operational_status = 'closed' AND close_date < '${day} 00:00:00'`,
      output_fields: "id",
      limit: 1,
      page: 1,
    });
    return parseFoundCount(result.message) ?? 0;
  }

  /** The daily sweep (RETENTION_SWEEP=on): once an hour after start, then every 24 hours. */
  start(): void {
    if (!this.policy.sweep || this.timer) return;
    const tick = () =>
      void this.run(false).catch((error: unknown) => this.log?.error?.({ err: error }, "retention: sweep failed"));
    const first = setTimeout(() => {
      tick();
      this.timer = setInterval(tick, DAY_MS);
      this.timer.unref();
    }, 3_600_000);
    first.unref();
    this.timer = first;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
