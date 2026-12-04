import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

import { AppError } from "../../core/errors.js";
import { RateLimiter } from "../../core/rate-limiter.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import type { ModelAnswer, ModelRequest, RcaModel } from "../../modules/problems/rca-ai.js";

/**
 * Token budgets for the AI features, per tenant ("" without tenancy), so a
 * loop, a script or a busy month cannot run up an unbounded LLM bill.
 *
 * - A monthly token allowance per tenant (AI_BUDGET_MONTHLY_TOKENS, with
 *   per-tenant overrides in AI_BUDGET_TENANTS) and a daily one
 *   (AI_BUDGET_DAILY_TOKENS) that stops a runaway day eating the month.
 * - A cap on requests per user per hour (AI_BUDGET_USER_PER_HOUR).
 * - Before each call the request's likely size is reserved, so parallel
 *   requests cannot all slip under the line together.
 * - Alerts: a warn-level `ai_budget_alert` log line the first time a tenant
 *   passes each threshold in a month (AI_BUDGET_ALERT_PERCENT, default 80
 *   and 100). The log goes to CloudWatch / Azure Monitor, where a metric
 *   filter raises the alarm. Each threshold fires once per tenant and month,
 *   across BFF instances when the store is MySQL.
 *
 * Usage is counted from what the provider reports (input + output tokens).
 * The cost shown is an estimate from AI_PRICE_*_PER_MTOK; the provider's
 * invoice is the real figure.
 */

export interface AiBudgetConfig {
  /** Tokens per tenant per calendar month (UTC). 0: AI calls refused. */
  monthlyTokens: number;
  /** Tokens per tenant per day (UTC). 0: no daily cap. */
  dailyTokens: number;
  /** Monthly allowance per tenant id, overriding monthlyTokens. */
  tenantMonthlyTokens: Record<string, number>;
  /** Requests per user per hour. 0: no per-user cap. */
  userRequestsPerHour: number;
  /** Percentages of the monthly allowance that raise an alert, ascending. */
  alertPercents: number[];
  /** USD per million tokens, for the cost estimate only. */
  priceInputPerMTok: number;
  priceOutputPerMTok: number;
}

export const DEFAULT_AI_BUDGET: AiBudgetConfig = {
  monthlyTokens: 2_000_000,
  dailyTokens: 500_000,
  tenantMonthlyTokens: {},
  userRequestsPerHour: 20,
  alertPercents: [80, 100],
  priceInputPerMTok: 4,
  priceOutputPerMTok: 20,
};

export interface UsageTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
}

const ZERO: UsageTotals = { requests: 0, inputTokens: 0, outputTokens: 0 };
const tokensOf = (t: UsageTotals) => t.inputTokens + t.outputTokens;

/* ------------------------------------------------------------------------- *
 * Stores
 * ------------------------------------------------------------------------- */

export interface AiUsageStore {
  /** Adds one request's usage to the tenant's day (YYYY-MM-DD). */
  add(tenantId: string, day: string, usage: { inputTokens: number; outputTokens: number }): Promise<void>;
  /** The tenant's usage over the days from `fromDay` to `toDay`, inclusive. */
  totals(tenantId: string, fromDay: string, toDay: string): Promise<UsageTotals>;
  /** True the first time this tenant claims this alert level this month. */
  claimAlert(tenantId: string, month: string, percent: number): Promise<boolean>;
}

/** Tests, and SESSION_STORE=memory (lost on restart, like sessions). */
export class MemoryAiUsageStore implements AiUsageStore {
  private readonly days = new Map<string, UsageTotals>();
  private readonly alerts = new Set<string>();

  async add(tenantId: string, day: string, usage: { inputTokens: number; outputTokens: number }): Promise<void> {
    const key = `${tenantId}\u0000${day}`;
    const row = this.days.get(key) ?? { ...ZERO };
    this.days.set(key, {
      requests: row.requests + 1,
      inputTokens: row.inputTokens + usage.inputTokens,
      outputTokens: row.outputTokens + usage.outputTokens,
    });
  }

  async totals(tenantId: string, fromDay: string, toDay: string): Promise<UsageTotals> {
    const sum = { ...ZERO };
    for (const [key, row] of this.days) {
      const [tenant, day] = key.split("\u0000") as [string, string];
      if (tenant !== tenantId || day < fromDay || day > toDay) continue;
      sum.requests += row.requests;
      sum.inputTokens += row.inputTokens;
      sum.outputTokens += row.outputTokens;
    }
    return sum;
  }

  async claimAlert(tenantId: string, month: string, percent: number): Promise<boolean> {
    const key = `${tenantId}\u0000${month}\u0000${percent}`;
    if (this.alerts.has(key)) return false;
    this.alerts.add(key);
    return true;
  }
}

/** Tables `bff_ai_usage` and `bff_ai_budget_alerts` in the BFF's own database, created on first use. */
export class MySqlAiUsageStore implements AiUsageStore {
  private ready?: Promise<void>;

  constructor(private readonly pool: Pool) {}

  private init(): Promise<void> {
    this.ready ??= (async () => {
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_ai_usage (
           tenant_id VARCHAR(64) NOT NULL,
           day DATE NOT NULL,
           requests INT UNSIGNED NOT NULL DEFAULT 0,
           input_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
           output_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
           PRIMARY KEY (tenant_id, day)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      );
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS bff_ai_budget_alerts (
           tenant_id VARCHAR(64) NOT NULL,
           month CHAR(7) NOT NULL,
           percent SMALLINT UNSIGNED NOT NULL,
           raised_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
           PRIMARY KEY (tenant_id, month, percent)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      );
    })().catch((error: unknown) => {
      this.ready = undefined;
      throw error;
    });
    return this.ready;
  }

  async add(tenantId: string, day: string, usage: { inputTokens: number; outputTokens: number }): Promise<void> {
    await this.init();
    await this.pool.query(
      `INSERT INTO bff_ai_usage (tenant_id, day, requests, input_tokens, output_tokens) VALUES (?, ?, 1, ?, ?)
       ON DUPLICATE KEY UPDATE requests = requests + 1,
         input_tokens = input_tokens + VALUES(input_tokens),
         output_tokens = output_tokens + VALUES(output_tokens)`,
      [tenantId, day, usage.inputTokens, usage.outputTokens],
    );
  }

  async totals(tenantId: string, fromDay: string, toDay: string): Promise<UsageTotals> {
    await this.init();
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,
              COALESCE(SUM(output_tokens),0) AS output_tokens
         FROM bff_ai_usage WHERE tenant_id = ? AND day BETWEEN ? AND ?`,
      [tenantId, fromDay, toDay],
    );
    const row: Record<string, unknown> = rows[0] ?? {};
    return {
      requests: Number(row["requests"] ?? 0),
      inputTokens: Number(row["input_tokens"] ?? 0),
      outputTokens: Number(row["output_tokens"] ?? 0),
    };
  }

  async claimAlert(tenantId: string, month: string, percent: number): Promise<boolean> {
    await this.init();
    const [result] = await this.pool.query<ResultSetHeader>(
      "INSERT IGNORE INTO bff_ai_budget_alerts (tenant_id, month, percent) VALUES (?, ?, ?)",
      [tenantId, month, percent],
    );
    return result.affectedRows === 1;
  }
}

/* ------------------------------------------------------------------------- *
 * The budget
 * ------------------------------------------------------------------------- */

export interface BudgetLog {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

/** For a BFF built without a logger (some tests). */
export const SILENT_BUDGET_LOG: BudgetLog = { info: () => {}, warn: () => {} };

export interface AiUsageReport {
  tenant: string;
  month: string;
  monthly: UsageTotals & { tokens: number; budget: number; percent: number; estimatedCostUsd: number };
  today: UsageTotals & { tokens: number; budget: number };
  userRequestsPerHour: number;
  alertPercents: number[];
  prices: { inputPerMTok: number; outputPerMTok: number; currency: "USD" };
}

/** Output tokens a single request may use: the drafter's max_tokens. */
export const MAX_OUTPUT_TOKENS = 16_000;

/** A safe over-estimate of the input tokens for a text: about 3 characters per token. */
export const estimateInputTokens = (request: ModelRequest) =>
  Math.ceil((request.system.length + request.user.length + JSON.stringify(request.schema).length) / 3);

const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const monthOf = (at: Date) => at.toISOString().slice(0, 7);

export class AiBudget {
  /** Tokens reserved by requests still running, per tenant. */
  private readonly inFlight = new Map<string, number>();
  private readonly perUser: RateLimiter;

  constructor(
    private readonly config: AiBudgetConfig,
    private readonly store: AiUsageStore,
    private readonly log: BudgetLog,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.perUser = new RateLimiter(Math.max(1, config.userRequestsPerHour), 3_600_000, () => this.now().getTime(), "ai-user");
  }

  monthlyBudget(tenantId: string): number {
    return this.config.tenantMonthlyTokens[tenantId] ?? this.config.monthlyTokens;
  }

  private costUsd(t: UsageTotals): number {
    const cost =
      (t.inputTokens * this.config.priceInputPerMTok + t.outputTokens * this.config.priceOutputPerMTok) / 1_000_000;
    return Math.round(cost * 100) / 100;
  }

  async report(tenantId: string): Promise<AiUsageReport> {
    const at = this.now();
    const month = monthOf(at);
    const [monthly, today] = await Promise.all([
      this.store.totals(tenantId, `${month}-01`, `${month}-31`),
      this.store.totals(tenantId, dayOf(at), dayOf(at)),
    ]);
    const budget = this.monthlyBudget(tenantId);
    return {
      tenant: tenantId,
      month,
      monthly: {
        ...monthly,
        tokens: tokensOf(monthly),
        budget,
        percent: budget > 0 ? Math.round((tokensOf(monthly) / budget) * 1000) / 10 : 100,
        estimatedCostUsd: this.costUsd(monthly),
      },
      today: { ...today, tokens: tokensOf(today), budget: this.config.dailyTokens },
      userRequestsPerHour: this.config.userRequestsPerHour,
      alertPercents: this.config.alertPercents,
      prices: { inputPerMTok: this.config.priceInputPerMTok, outputPerMTok: this.config.priceOutputPerMTok, currency: "USD" },
    };
  }

  /**
   * Checks the caller and tenant may spend `reserve` more tokens and holds
   * them; the returned function releases the hold. Throws `rate_limited`.
   */
  async reserve(tenantId: string, login: string, reserve: number, feature: string): Promise<() => void> {
    const budget = this.monthlyBudget(tenantId);
    if (budget <= 0) {
      throw new AppError("forbidden", "AI features have no allowance for this organisation. Ask your administrator.");
    }
    if (this.config.userRequestsPerHour > 0) {
      const key = `${tenantId}\u0000${login}`;
      if (!(await this.perUser.allow(key))) {
        const minutes = Math.max(1, Math.ceil((await this.perUser.retryAfterMs(key)) / 60_000));
        this.log.warn({ event: "ai_budget_refused", reason: "user_hourly", tenant: tenantId, login, feature }, "AI request refused");
        throw new AppError(
          "rate_limited",
          `You have used your ${this.config.userRequestsPerHour} AI requests for this hour. Try again in ${minutes} minutes.`,
          { details: { retryAfterSeconds: minutes * 60 } },
        );
      }
    }
    const at = this.now();
    const month = monthOf(at);
    const [monthly, today] = await Promise.all([
      this.store.totals(tenantId, `${month}-01`, `${month}-31`),
      this.config.dailyTokens > 0 ? this.store.totals(tenantId, dayOf(at), dayOf(at)) : Promise.resolve(ZERO),
    ]);
    const held = this.inFlight.get(tenantId) ?? 0;
    if (tokensOf(monthly) + held + reserve > budget) {
      this.log.warn(
        { event: "ai_budget_refused", reason: "monthly", tenant: tenantId, login, feature, used: tokensOf(monthly), budget },
        "AI request refused: monthly allowance used up",
      );
      throw new AppError(
        "rate_limited",
        `This organisation's AI allowance for ${month} is used up (${tokensOf(monthly).toLocaleString("en")} of ${budget.toLocaleString("en")} tokens). It renews on the 1st; an administrator can raise it.`,
      );
    }
    if (this.config.dailyTokens > 0 && tokensOf(today) + held + reserve > this.config.dailyTokens) {
      this.log.warn(
        { event: "ai_budget_refused", reason: "daily", tenant: tenantId, login, feature, used: tokensOf(today), budget: this.config.dailyTokens },
        "AI request refused: daily allowance used up",
      );
      throw new AppError("rate_limited", "This organisation's AI allowance for today is used up. It renews at midnight UTC.");
    }
    this.inFlight.set(tenantId, held + reserve);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.inFlight.get(tenantId) ?? 0) - reserve;
      if (left > 0) this.inFlight.set(tenantId, left);
      else this.inFlight.delete(tenantId);
    };
  }

  /** Records what a request used and raises any threshold it crossed. */
  async record(tenantId: string, login: string, feature: string, answer: Pick<ModelAnswer, "usage" | "model">): Promise<void> {
    const at = this.now();
    await this.store.add(tenantId, dayOf(at), answer.usage);
    const month = monthOf(at);
    const monthly = await this.store.totals(tenantId, `${month}-01`, `${month}-31`);
    const budget = this.monthlyBudget(tenantId);
    this.log.info(
      {
        event: "ai_usage",
        tenant: tenantId,
        login,
        feature,
        model: answer.model,
        usage: answer.usage,
        monthTokens: tokensOf(monthly),
        budget,
      },
      "AI usage recorded",
    );
    const percent = budget > 0 ? (tokensOf(monthly) / budget) * 100 : 100;
    for (const level of this.config.alertPercents) {
      if (percent < level) break;
      if (await this.store.claimAlert(tenantId, month, level)) {
        this.log.warn(
          {
            event: "ai_budget_alert",
            tenant: tenantId,
            month,
            percent: level,
            used: tokensOf(monthly),
            budget,
            estimatedCostUsd: this.costUsd(monthly),
          },
          `AI budget alert: tenant "${tenantId || "(default)"}" has used ${level}% of its ${month} allowance`,
        );
      }
    }
  }
}

/**
 * A model that spends from the budget: the reservation is checked before the
 * call, and the provider's reported usage recorded after it.
 */
export class BudgetedModel implements RcaModel {
  constructor(
    private readonly inner: RcaModel,
    private readonly budget: AiBudget,
    private readonly feature: string,
  ) {}

  async complete(request: ModelRequest): Promise<ModelAnswer> {
    const tenantId = currentTenant()?.id ?? "";
    const login = currentCaller()?.login ?? "(service account)";
    const release = await this.budget.reserve(tenantId, login, estimateInputTokens(request) + MAX_OUTPUT_TOKENS, this.feature);
    try {
      const answer = await this.inner.complete(request);
      await this.budget.record(tenantId, login, this.feature, answer);
      return answer;
    } finally {
      release();
    }
  }
}
