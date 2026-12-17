import { randomUUID } from "node:crypto";

import { badRequest, notFound } from "../../core/errors.js";
import {
  currentCaller,
  currentTenant,
  runAs,
  runAsServiceAccount,
  runInLane,
  type TenantScope,
} from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import type { Mailer } from "../../platform/auth/mailer.js";
import type { DocStore } from "../../shared/doc-store.js";
import { isTimeZone, nextRunAfter, periodDays } from "./next-run.js";
import { renderReport, REPORT_CATALOGUE, type ReportBuilder } from "./report-builder.js";
import type {
  ReportRunResult,
  ReportSchedule,
  ReportScheduleInput,
  ReportSchedulesDto,
} from "./reports.types.js";

/**
 * Report schedules: an administrator's "email this report to these people
 * every Monday at 08:00". Kept per tenant in the platform's own database
 * (bff_documents, kind "report-schedule"), with when each next sends.
 *
 * The background check runs every `intervalMs` in the background lane, as
 * the service account, once per tenant. A due schedule is claimed before it
 * sends: its next send time moves forward and is saved first, so a check
 * that overlaps, fails half way or restarts never sends the same slot twice.
 * A server that was down past several slots sends once, then resumes.
 */

const KIND = "report-schedule";
const MAX_SCHEDULES = 100;

export interface ReportScope {
  key: string;
  tenant?: TenantScope;
}

export class ReportSchedulesService {
  private inFlight?: Promise<void>;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly store: DocStore,
    private readonly builder: ReportBuilder,
    private readonly scopes: () => Promise<ReportScope[]>,
    private readonly options: {
      defaultTimeZone: string;
      /** How often the background check runs; 0 turns it off. */
      intervalMs: number;
      productName: string;
      mailer?: Mailer;
      logger?: Logger;
      now?: () => number;
    },
  ) {}

  private now(): Date {
    return new Date((this.options.now ?? Date.now)());
  }

  private tenantKey(): string {
    return currentTenant()?.id ?? "";
  }

  private running(): boolean {
    return this.options.intervalMs > 0 && this.options.mailer !== undefined;
  }

  /* --------------------------------------------------------------------- *
   * CRUD, for the caller's own tenant
   * --------------------------------------------------------------------- */

  private async all(key: string): Promise<ReportSchedule[]> {
    const docs = await this.store.list<ReportSchedule>(key, KIND);
    return docs.map((d) => d.body).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  private async one(key: string, id: string): Promise<ReportSchedule> {
    const doc = await this.store.get<ReportSchedule>(key, KIND, id);
    if (!doc) throw notFound(`Report schedule ${id} was not found.`);
    return doc.body;
  }

  async list(): Promise<ReportSchedulesDto> {
    return {
      items: await this.all(this.tenantKey()),
      reports: REPORT_CATALOGUE,
      mailConfigured: this.options.mailer !== undefined,
      schedulerRunning: this.running(),
      defaultTimeZone: this.options.defaultTimeZone,
    };
  }

  async get(id: string): Promise<ReportSchedule> {
    return this.one(this.tenantKey(), id);
  }

  /** The stored form of an input, with the next send worked out. */
  private complete(input: ReportScheduleInput, base: Partial<ReportSchedule>): ReportSchedule {
    const timeZone = input.timeZone?.trim() || this.options.defaultTimeZone;
    if (!isTimeZone(timeZone)) throw badRequest(`"${timeZone}" is not a time zone.`);
    const recipients = [...new Set(input.recipients.map((r) => r.trim().toLowerCase()).filter(Boolean))];
    if (recipients.length === 0) throw badRequest("Add at least one recipient.");
    const now = this.now();
    const at = now.toISOString();
    const schedule: ReportSchedule = {
      id: base.id ?? randomUUID(),
      name: input.name.trim(),
      report: input.report,
      frequency: input.frequency,
      time: input.time,
      ...(input.frequency === "weekly" ? { dayOfWeek: input.dayOfWeek ?? 1 } : {}),
      ...(input.frequency === "monthly" ? { dayOfMonth: input.dayOfMonth ?? 1 } : {}),
      timeZone,
      recipients,
      attachCsv: input.attachCsv,
      enabled: input.enabled,
      nextRunAt: "",
      ...(base.lastRunAt ? { lastRunAt: base.lastRunAt } : {}),
      ...(base.lastResult ? { lastResult: base.lastResult } : {}),
      createdAt: base.createdAt ?? at,
      updatedAt: at,
      updatedBy: currentCaller()?.login ?? "",
    };
    schedule.nextRunAt = schedule.enabled ? nextRunAfter(schedule, now).toISOString() : "";
    return schedule;
  }

  async create(input: ReportScheduleInput): Promise<ReportSchedule> {
    const key = this.tenantKey();
    if ((await this.all(key)).length >= MAX_SCHEDULES) throw badRequest(`At most ${MAX_SCHEDULES} report schedules.`);
    const schedule = this.complete(input, {});
    await this.store.put(key, KIND, schedule.id, schedule, schedule.updatedBy);
    return schedule;
  }

  async update(id: string, input: ReportScheduleInput): Promise<ReportSchedule> {
    const key = this.tenantKey();
    const existing = await this.one(key, id);
    const schedule = this.complete(input, existing);
    await this.store.put(key, KIND, id, schedule, schedule.updatedBy);
    return schedule;
  }

  async remove(id: string): Promise<void> {
    const key = this.tenantKey();
    await this.one(key, id);
    await this.store.delete(key, KIND, id);
  }

  /** "Send now": the report goes at once; the schedule's own slots are unchanged. */
  async sendNow(id: string): Promise<ReportSchedule> {
    const key = this.tenantKey();
    const schedule = await this.one(key, id);
    if (!this.options.mailer) throw badRequest("No mail server is configured, so reports cannot be emailed.");
    const result = await runInLane("background", () => runAsServiceAccount(() => this.send(schedule, "manual")));
    return this.record(key, id, result);
  }

  /* --------------------------------------------------------------------- *
   * The background check
   * --------------------------------------------------------------------- */

  start(): void {
    if (this.timer || !this.running()) return;
    const tick = () =>
      void this.runDue().catch((error: unknown) =>
        this.options.logger?.error?.({ err: error }, "scheduled reports check failed"),
      );
    this.timer = setInterval(tick, this.options.intervalMs);
    this.timer.unref?.();
    tick();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.inFlight?.catch(() => undefined);
  }

  /** Sends every due schedule of every tenant. Overlapping calls share the check in flight. */
  runDue(): Promise<void> {
    this.inFlight ??= (async () => {
      for (const scope of await this.scopes()) {
        await runAs(
          undefined,
          () => runInLane("background", () => runAsServiceAccount(() => this.runScope(scope.key))),
          scope.tenant,
        );
      }
    })().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async runScope(key: string): Promise<void> {
    for (const schedule of await this.all(key)) {
      const now = this.now();
      if (!schedule.enabled || !schedule.nextRunAt || Date.parse(schedule.nextRunAt) > now.getTime()) continue;
      // Claim the slot first: the next send moves past now and is saved
      // before anything goes out.
      const claimed: ReportSchedule = {
        ...schedule,
        nextRunAt: nextRunAfter(schedule, now).toISOString(),
        lastRunAt: now.toISOString(),
      };
      await this.store.put(key, KIND, schedule.id, claimed, schedule.updatedBy);
      const result = await this.send(claimed, "scheduled");
      await this.record(key, schedule.id, result);
    }
  }

  /** Builds, renders and emails the report to every recipient. */
  private async send(schedule: ReportSchedule, trigger: ReportRunResult["trigger"]): Promise<ReportRunResult> {
    const now = this.now();
    const base = { at: now.toISOString(), trigger, recipients: schedule.recipients.length };
    try {
      if (!this.options.mailer) throw new Error("No mail server is configured.");
      const table = await this.builder.build(schedule.report, periodDays(schedule.frequency), now);
      const rendered = renderReport(table, schedule.name, this.options.productName, schedule.attachCsv);
      const failures: string[] = [];
      for (const to of schedule.recipients) {
        try {
          await this.options.mailer.send({
            to,
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
            design: rendered.design,
            headers: { "Auto-Submitted": "auto-generated" },
            ...(schedule.attachCsv
              ? { attachments: [{ filename: rendered.filename, content: rendered.csv, contentType: "text/csv; charset=utf-8" }] }
              : {}),
          });
        } catch (error) {
          failures.push(`${to}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      this.options.logger?.info?.(
        { schedule: schedule.id, report: schedule.report, sent: schedule.recipients.length - failures.length, failed: failures.length },
        "scheduled report sent",
      );
      return failures.length ? { ...base, ok: false, error: `Not delivered to ${failures.join("; ")}`.slice(0, 1_000) } : { ...base, ok: true };
    } catch (error) {
      this.options.logger?.error?.({ err: error, schedule: schedule.id }, "scheduled report failed");
      return { ...base, ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 1_000) };
    }
  }

  /** Saves the outcome on the schedule as it now stands (it may have been edited meanwhile). */
  private async record(key: string, id: string, result: ReportRunResult): Promise<ReportSchedule> {
    const doc = await this.store.get<ReportSchedule>(key, KIND, id);
    if (!doc) throw notFound(`Report schedule ${id} was not found.`);
    const updated: ReportSchedule = { ...doc.body, lastResult: result, ...(result.trigger === "manual" ? {} : { lastRunAt: result.at }) };
    await this.store.put(key, KIND, id, updated, doc.updatedBy);
    return updated;
  }
}
