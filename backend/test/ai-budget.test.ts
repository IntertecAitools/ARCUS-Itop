import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runAs } from "../src/core/request-context.js";
import {
  AiBudget,
  BudgetedModel,
  DEFAULT_AI_BUDGET,
  MemoryAiUsageStore,
  type AiBudgetConfig,
} from "../src/platform/ai-budget/ai-budget.js";
import type { ModelRequest, RcaModel } from "../src/modules/problems/rca-ai.js";

const request: ModelRequest = { system: "s".repeat(300), user: "u".repeat(2_700), schema: {} };

class FakeModel implements RcaModel {
  calls = 0;
  constructor(private readonly usage = { inputTokens: 1_000, outputTokens: 500 }, private readonly delayMs = 0) {}
  async complete() {
    this.calls += 1;
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    return { text: "{}", model: "claude-opus-5-5", usage: this.usage };
  }
}

function setup(overrides: Partial<AiBudgetConfig> = {}, at = new Date("2026-12-03T10:00:00Z")) {
  const logs: Array<{ level: string; obj: Record<string, unknown> }> = [];
  const log = {
    info: (obj: unknown) => logs.push({ level: "info", obj: obj as Record<string, unknown> }),
    warn: (obj: unknown) => logs.push({ level: "warn", obj: obj as Record<string, unknown> }),
  };
  const clock = { now: at };
  const store = new MemoryAiUsageStore();
  const budget = new AiBudget({ ...DEFAULT_AI_BUDGET, ...overrides }, store, log, () => clock.now);
  return { budget, store, logs, clock };
}

const caller = (login: string) => ({
  userId: 1, login, contactId: 0, name: login, email: "", kind: "staff" as const,
  profiles: [], isAdmin: false, allowedOrgIds: [], orgId: 0,
});
const acme = { id: "acme", name: "Acme", orgIds: [1] };
const globex = { id: "globex", name: "Globex", orgIds: [2] };

describe("AI budget (AI-15)", () => {
  it("records usage per tenant and reports it with an estimated cost", async () => {
    const { budget } = setup();
    const model = new BudgetedModel(new FakeModel({ inputTokens: 100_000, outputTokens: 10_000 }), budget, "rca_draft");
    await runAs(caller("pm"), () => model.complete(request), acme);
    await runAs(caller("pm"), () => model.complete(request), acme);
    const report = await budget.report("acme");
    assert.equal(report.monthly.requests, 2);
    assert.equal(report.monthly.tokens, 220_000);
    assert.equal(report.monthly.percent, 11);
    // 200k input at $4/M + 20k output at $20/M = 0.80 + 0.40
    assert.equal(report.monthly.estimatedCostUsd, 1.2);
    assert.equal((await budget.report("globex")).monthly.tokens, 0, "tenants are counted apart");
  });

  it("refuses a request once the tenant's monthly allowance is used up, without calling the model", async () => {
    const { budget, logs } = setup({ monthlyTokens: 55_000, dailyTokens: 0, userRequestsPerHour: 0 });
    const inner = new FakeModel({ inputTokens: 30_000, outputTokens: 10_000 });
    const model = new BudgetedModel(inner, budget, "rca_draft");
    await runAs(caller("pm"), () => model.complete(request), acme);
    // 40k used + ~1k input + 16k max output reserved > 55k
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), (e: Error & { status?: number }) => {
      assert.equal(e.status, 429);
      assert.match(e.message, /AI allowance for 2026-12 is used up/);
      return true;
    });
    assert.equal(inner.calls, 1);
    assert.ok(logs.some((l) => l.obj["event"] === "ai_budget_refused" && l.obj["reason"] === "monthly"));
    // Another tenant is not affected.
    await runAs(caller("pm"), () => model.complete(request), globex);
    assert.equal(inner.calls, 2);
  });

  it("renews the allowance with the month", async () => {
    const { budget, clock } = setup({ monthlyTokens: 40_000, dailyTokens: 0, userRequestsPerHour: 0 });
    const model = new BudgetedModel(new FakeModel({ inputTokens: 20_000, outputTokens: 5_000 }), budget, "x");
    await runAs(caller("pm"), () => model.complete(request), acme);
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), /used up/);
    clock.now = new Date("2027-01-01T00:05:00Z");
    await runAs(caller("pm"), () => model.complete(request), acme);
  });

  it("applies the daily cap", async () => {
    const { budget, logs } = setup({ dailyTokens: 30_000, userRequestsPerHour: 0 });
    const model = new BudgetedModel(new FakeModel({ inputTokens: 10_000, outputTokens: 5_000 }), budget, "x");
    await runAs(caller("pm"), () => model.complete(request), acme);
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), /allowance for today/);
    assert.ok(logs.some((l) => l.obj["reason"] === "daily"));
  });

  it("uses per-tenant overrides, and 0 turns AI off for a tenant", async () => {
    const { budget } = setup({ tenantMonthlyTokens: { acme: 0, globex: 5_000_000 } });
    const model = new BudgetedModel(new FakeModel(), budget, "x");
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), /no allowance/);
    assert.equal(budget.monthlyBudget("globex"), 5_000_000);
    assert.equal(budget.monthlyBudget("other"), DEFAULT_AI_BUDGET.monthlyTokens);
  });

  it("caps requests per user per hour, with Retry-After details", async () => {
    const { budget, clock } = setup({ userRequestsPerHour: 2 });
    const model = new BudgetedModel(new FakeModel(), budget, "x");
    await runAs(caller("pm"), () => model.complete(request), acme);
    await runAs(caller("pm"), () => model.complete(request), acme);
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), (e: Error & { details?: { retryAfterSeconds?: number } }) => {
      assert.match(e.message, /2 AI requests for this hour/);
      assert.ok((e.details?.retryAfterSeconds ?? 0) > 0);
      return true;
    });
    await runAs(caller("other"), () => model.complete(request), acme); // another user is free
    clock.now = new Date(clock.now.getTime() + 3_600_001);
    await runAs(caller("pm"), () => model.complete(request), acme);
  });

  it("reserves in-flight requests so parallel calls cannot all slip under the line", async () => {
    const { budget } = setup({ monthlyTokens: 40_000, dailyTokens: 0, userRequestsPerHour: 0 });
    const inner = new FakeModel({ inputTokens: 1_000, outputTokens: 1_000 }, 20);
    const model = new BudgetedModel(inner, budget, "x");
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => runAs(caller("pm"), () => model.complete(request), acme)),
    );
    // Each reserves ~17k (input estimate + 16k output): only two fit in 40k at once.
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.equal(inner.calls, 2);
  });

  it("releases the reservation when the model fails", async () => {
    const { budget } = setup({ monthlyTokens: 20_000, dailyTokens: 0, userRequestsPerHour: 0 });
    const failing: RcaModel = { complete: async () => { throw new Error("boom"); } };
    const model = new BudgetedModel(failing, budget, "x");
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), /boom/);
    await assert.rejects(runAs(caller("pm"), () => model.complete(request), acme), /boom/, "not refused as over budget");
  });

  it("raises each alert threshold once per tenant and month", async () => {
    const { budget, logs, clock } = setup({ monthlyTokens: 100_000, dailyTokens: 0, userRequestsPerHour: 0, alertPercents: [50, 80, 100] });
    const model = new BudgetedModel(new FakeModel({ inputTokens: 20_000, outputTokens: 10_000 }), budget, "x");
    const alerts = () => logs.filter((l) => l.obj["event"] === "ai_budget_alert").map((l) => l.obj["percent"]);
    await runAs(caller("pm"), () => model.complete(request), acme); // 30%
    assert.deepEqual(alerts(), []);
    await runAs(caller("pm"), () => model.complete(request), acme); // 60%
    assert.deepEqual(alerts(), [50]);
    await budget.record("acme", "pm", "x", { model: "m", usage: { inputTokens: 25_000, outputTokens: 0 } }); // 85%
    await budget.record("acme", "pm", "x", { model: "m", usage: { inputTokens: 1_000, outputTokens: 0 } }); // 86%
    assert.deepEqual(alerts(), [50, 80]);
    await budget.record("acme", "pm", "x", { model: "m", usage: { inputTokens: 20_000, outputTokens: 0 } }); // 106%
    assert.deepEqual(alerts(), [50, 80, 100]);
    assert.ok(logs.filter((l) => l.obj["event"] === "ai_budget_alert").every((l) => l.level === "warn"));
    clock.now = new Date("2027-01-02T00:00:00Z");
    await budget.record("acme", "pm", "x", { model: "m", usage: { inputTokens: 60_000, outputTokens: 0 } });
    assert.deepEqual(alerts(), [50, 80, 100, 50]);
  });
});
