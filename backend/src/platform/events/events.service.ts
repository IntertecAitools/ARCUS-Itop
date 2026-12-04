import { AppError } from "../../core/errors.js";
import { runAsServiceAccount, runInLane } from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import {
  newEventId,
  type Correlation,
  type EventQueue,
  type InboundEvent,
  type QueuedEvent,
  type QueueStats,
  type Severity,
} from "./event-queue.js";

/**
 * Event intake (ARC-17, PRF-08): monitoring alerts become incidents without
 * slowing the agent workspace.
 *
 *   1. POST /api/events/ingest accepts a batch: validated, written to the
 *      durable queue, answered 202. No engine call on this path.
 *   2. Back-pressure: past EVENTS_QUEUE_MAX waiting events the answer is 429
 *      with Retry-After, so the sender holds on to its alerts (every
 *      monitoring tool retries) instead of the BFF buffering without bound.
 *   3. A worker drains the queue in the background lane (its own engine-call
 *      cap), a batch at a time, so its engine calls never queue in front of
 *      an agent's.
 *   4. Time-based correlation: events with the same key within
 *      EVENTS_CORRELATION_WINDOW of the last one feed the same incident (one
 *      case-log entry per batch) instead of opening a new one each. An alert
 *      storm of 10,000 copies of one fault is one incident.
 */
export interface IncidentSink {
  create(input: { title: string; description: string; severity: Severity }): Promise<{ id: string; ref: string }>;
  addLogEntry(id: string, text: string): Promise<void>;
}

export interface EventsConfig {
  token: string;
  queueMax: number;
  batchSize: number;
  intervalMs: number;
  correlationWindowMs: number;
  leaseMs: number;
  maxAttempts: number;
  /** Groups written to the engine at once; keep at or under the background lane's cap. */
  concurrency: number;
}

export const DEFAULT_EVENTS: Omit<EventsConfig, "token"> = {
  queueMax: 50_000,
  batchSize: 500,
  intervalMs: 2_000,
  correlationWindowMs: 15 * 60_000,
  leaseMs: 120_000,
  maxAttempts: 5,
  concurrency: 2,
};

const SEVERITIES: readonly Severity[] = ["critical", "major", "minor", "warning", "info", "ok"];
const MAX_BATCH = 500;
const MAX_TEXT = 4_000;
/** Events listed in one case-log entry; the rest are counted. */
const LOG_LIST = 20;

/** Counts of events, except `incidents` (incidents opened) and `entries` (case-log entries added). */
export interface DrainResult {
  claimed: number;
  created: number;
  appended: number;
  dropped: number;
  failed: number;
  incidents: number;
  entries: number;
}

export interface EventsTotals extends DrainResult {
  accepted: number;
  refused: number;
}

/** Turns arbitrary JSON into events, or says why not. */
export function parseEvents(body: unknown): InboundEvent[] {
  const list = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events)
      ? (body as { events: unknown[] }).events
      : [body];
  if (list.length === 0) throw new AppError("bad_request", "No events in the request.");
  if (list.length > MAX_BATCH) throw new AppError("bad_request", `At most ${MAX_BATCH} events per request.`);
  return list.map((raw, i) => {
    if (!raw || typeof raw !== "object") throw new AppError("bad_request", `Event ${i}: not an object.`);
    const r = raw as Record<string, unknown>;
    const text = (name: string, max = 255) => {
      const v = r[name];
      if (v === undefined || v === null || v === "") return undefined;
      if (typeof v !== "string" && typeof v !== "number") throw new AppError("bad_request", `Event ${i}: ${name} must be text.`);
      return String(v).slice(0, max);
    };
    const source = text("source", 64);
    const title = text("title");
    if (!source || !title) throw new AppError("bad_request", `Event ${i}: source and title are required.`);
    const severity = (text("severity", 16)?.toLowerCase() ?? "warning") as Severity;
    if (!SEVERITIES.includes(severity)) {
      throw new AppError("bad_request", `Event ${i}: severity must be one of ${SEVERITIES.join(", ")}.`);
    }
    const occurredAt = text("occurredAt", 40);
    if (occurredAt && Number.isNaN(Date.parse(occurredAt))) throw new AppError("bad_request", `Event ${i}: occurredAt is not a date.`);
    const resource = text("resource");
    const message = text("message", MAX_TEXT);
    const key = text("key");
    return {
      source,
      title,
      severity,
      ...(resource ? { resource } : {}),
      ...(message ? { message } : {}),
      ...(key ? { key } : {}),
      ...(occurredAt ? { occurredAt: new Date(occurredAt).toISOString() } : {}),
    };
  });
}

/**
 * The key events are grouped by: the sender's own, or source + resource +
 * the title with numbers taken out ("Disk 95% full" and "Disk 97% full" are
 * the same fault).
 */
export function correlationKey(e: InboundEvent): string {
  if (e.key) return `${e.source}|k|${e.key}`.toLowerCase();
  const title = e.title.replace(/\d+(?:[.,]\d+)?/g, "#").replace(/\s+/g, " ").trim();
  return `${e.source}|${e.resource ?? ""}|${title}`.toLowerCase();
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const line = (e: QueuedEvent) =>
  `${e.occurredAt.slice(0, 19).replace("T", " ")} UTC  ${e.severity.toUpperCase()}  ${e.title}${e.message ? ` - ${e.message.slice(0, 300)}` : ""}`;

export class EventIntakeService {
  private timer?: NodeJS.Timeout;
  private inFlight?: Promise<DrainResult>;
  private readonly totals: EventsTotals = { accepted: 0, refused: 0, claimed: 0, created: 0, appended: 0, dropped: 0, failed: 0, incidents: 0, entries: 0 };

  constructor(
    readonly config: EventsConfig,
    private readonly queue: EventQueue,
    private readonly sink: IncidentSink,
    private readonly logger?: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  ready(): Promise<void> {
    return this.queue.ready();
  }

  /**
   * Accepts a batch, or refuses all of it when the queue is full: a partial
   * accept would make the sender's retry duplicate the accepted part.
   */
  async accept(events: InboundEvent[]): Promise<{ accepted: number; depth: number }> {
    const stats = await this.queue.stats();
    if (stats.depth + events.length > this.config.queueMax) {
      this.totals.refused += events.length;
      throw new AppError("rate_limited", "The event queue is full. Retry later.", {
        details: { depth: stats.depth, max: this.config.queueMax, retryAfterSeconds: this.retryAfterSeconds() },
      });
    }
    const receivedAt = new Date(this.now()).toISOString();
    await this.queue.enqueue(
      events.map((e) => ({
        ...e,
        id: newEventId(),
        key: correlationKey(e),
        receivedAt,
        occurredAt: e.occurredAt ?? receivedAt,
        attempts: 0,
      })),
    );
    this.totals.accepted += events.length;
    return { accepted: events.length, depth: stats.depth + events.length };
  }

  /** Seconds a refused sender should wait: about how long the worker needs to drain a tenth of the queue. */
  retryAfterSeconds(): number {
    const perSecond = this.config.batchSize / (this.config.intervalMs / 1000);
    return Math.max(1, Math.min(300, Math.ceil(this.config.queueMax / 10 / Math.max(1, perSecond))));
  }

  /**
   * The event console: which faults are feeding which incident, how many
   * events each has had, and whether the last one cleared it.
   */
  async correlations(limit = 50): Promise<Array<Correlation & { state: "open" | "cleared" | "quiet" }>> {
    const now = this.now();
    return (await this.queue.recentCorrelations(limit)).map((c) => ({
      ...c,
      state: c.clearedAt ? "cleared" : now - Date.parse(c.lastSeen) > this.config.correlationWindowMs ? "quiet" : "open",
    }));
  }

  async stats(): Promise<QueueStats & { totals: EventsTotals; queueMax: number }> {
    return { ...(await this.queue.stats()), totals: { ...this.totals }, queueMax: this.config.queueMax };
  }

  start(): void {
    if (this.timer) return;
    const tick = () =>
      void this.drain().catch((error: unknown) => this.logger?.error({ err: error }, "event intake: drain failed"));
    this.timer = setInterval(tick, this.config.intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.inFlight?.catch(() => undefined);
  }

  /** One batch. Overlapping calls share the batch in flight. */
  drain(): Promise<DrainResult> {
    this.inFlight ??= runInLane("background", () => runAsServiceAccount(() => this.drainOnce())).finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async drainOnce(): Promise<DrainResult> {
    const result: DrainResult = { claimed: 0, created: 0, appended: 0, dropped: 0, failed: 0, incidents: 0, entries: 0 };
    const events = await this.queue.claim(this.config.batchSize, this.config.leaseMs);
    result.claimed = events.length;
    // Grouped by key, each group in time order: one engine write per group.
    const groups = new Map<string, QueuedEvent[]>();
    for (const e of events) (groups.get(e.key) ?? groups.set(e.key, []).get(e.key)!).push(e);
    // Groups have distinct keys, so they can be written side by side; the
    // background lane's cap still bounds what reaches the engine.
    const pending = [...groups.values()];
    const work = async () => {
      for (let group = pending.shift(); group; group = pending.shift()) {
        group.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
        try {
          const outcome = await this.handleGroup(group);
          result[outcome] += group.length;
          if (outcome === "created") result.incidents += 1;
          if (outcome === "appended") result.entries += 1;
          await this.queue.ack(group.map((e) => e.id));
        } catch (error) {
          result.failed += group.length;
          this.logger?.warn({ err: error, key: group[0]!.key, events: group.length }, "event intake: group failed, will retry");
          await this.queue.retry(group.map((e) => e.id), this.config.maxAttempts);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.config.concurrency) }, work));
    for (const k of ["claimed", "created", "appended", "dropped", "failed", "incidents", "entries"] as const) this.totals[k] += result[k];
    return result;
  }

  private async handleGroup(group: QueuedEvent[]): Promise<"created" | "appended" | "dropped"> {
    const first = group[0]!;
    const last = group[group.length - 1]!;
    const existing = await this.queue.correlation(first.key);
    const withinWindow =
      existing && Date.parse(first.occurredAt) - Date.parse(existing.lastSeen) <= this.config.correlationWindowMs;
    const problems = group.filter((e) => e.severity !== "ok");

    if (existing && withinWindow) {
      const text = this.logText(group, existing.count);
      try {
        await this.sink.addLogEntry(existing.incidentId, text);
        // The last word decides: "ok" marks the fault cleared, a new problem opens it again.
        const { clearedAt: _cleared, ...open } = existing;
        await this.queue.saveCorrelation({
          ...(last.severity === "ok" ? { ...existing, clearedAt: last.occurredAt } : open),
          lastSeen: last.occurredAt,
          count: existing.count + group.length,
        });
        return "appended";
      } catch (error) {
        // The incident is gone or closed: start a new one (below). A transport
        // fault is retried as a whole instead.
        if (!(error instanceof AppError) || error.code.startsWith("upstream_")) throw error;
        this.logger?.info?.({ ref: existing.ref, key: first.key }, "event intake: correlated incident refused the entry, opening a new one");
      }
    }
    // "All clear" with nothing open to clear: nothing to do.
    if (problems.length === 0) return "dropped";

    const head = problems[0]!;
    const worst = problems.reduce((w, e) => (SEVERITIES.indexOf(e.severity) < SEVERITIES.indexOf(w) ? e.severity : w), head.severity);
    const description =
      `<p>Raised from monitoring (${escapeHtml(head.source)}${head.resource ? `, ${escapeHtml(head.resource)}` : ""}).</p>` +
      (head.message ? `<p>${escapeHtml(head.message)}</p>` : "") +
      (group.length > 1 ? `<pre>${escapeHtml(group.slice(0, LOG_LIST).map(line).join("\n"))}</pre>` : "") +
      (group.length > LOG_LIST ? `<p>…and ${group.length - LOG_LIST} more.</p>` : "");
    const created = await this.sink.create({ title: `[${head.source}] ${head.title}`.slice(0, 255), description, severity: worst });
    const correlation: Correlation = {
      key: first.key,
      incidentId: created.id,
      ref: created.ref,
      firstSeen: first.occurredAt,
      lastSeen: last.occurredAt,
      count: group.length,
      title: head.title,
      ...(last.severity === "ok" ? { clearedAt: last.occurredAt } : {}),
    };
    await this.queue.saveCorrelation(correlation);
    return "created";
  }

  private logText(group: QueuedEvent[], before: number): string {
    const lines = group.slice(0, LOG_LIST).map(line);
    if (group.length > LOG_LIST) lines.push(`…and ${group.length - LOG_LIST} more.`);
    const cleared = group[group.length - 1]!.severity === "ok";
    return (
      `${group.length} more monitoring event${group.length === 1 ? "" : "s"} (${before + group.length} in all)` +
      `${cleared ? "; the last one reports the fault cleared" : ""}:\n\n${lines.join("\n")}`
    );
  }
}

/** iTop urgency/impact from a monitoring severity (1 = highest). */
export function urgencyImpact(severity: Severity): { urgency: string; impact: string } {
  switch (severity) {
    case "critical":
      return { urgency: "1", impact: "1" };
    case "major":
      return { urgency: "2", impact: "2" };
    case "minor":
      return { urgency: "3", impact: "2" };
    default:
      return { urgency: "4", impact: "3" };
  }
}
