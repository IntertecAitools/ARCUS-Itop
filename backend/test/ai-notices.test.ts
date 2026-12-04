import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Mail } from "../src/platform/auth/mailer.js";
import { AiNoticesService, policyCheck, summariseEvalResults, type ModelChange } from "../src/platform/ai-notices/ai-notices.service.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { tenantApp } from "./product-helpers.js";

/** The shape the AI-09 harness writes (backend/eval/results). */
const RESULTS = {
  ranAt: "2026-12-04T03:47:23.320Z",
  datasets: ["tickets-v1", "rca-v1"],
  mode: "llm",
  baseline: { categorisation: { n: 32, categoryAccuracy: 0.6875, perLabel: { email: { n: 5, correct: 1 } }, errors: [{ title: "x" }] }, rca: { top1: 0.875, mrr: 0.938 } },
  llm: { rca: { causeNamed: 0.875 } },
};

function service(today = "2026-12-04", runningModel?: string) {
  const sent: Mail[] = [];
  const s = new AiNoticesService({
    store: new MemoryDocStore(),
    minNoticeDays: 30,
    ...(runningModel ? { runningModel } : {}),
    mailer: { send: async (m) => void sent.push(m) },
    productName: "Arcus",
    now: () => new Date(`${today}T10:00:00Z`),
  });
  return { s, sent };
}

const input = {
  feature: "rca-draft" as const,
  fromModel: "claude-sonnet-5",
  toModel: "claude-sonnet-5-5",
  reason: "Better root-cause drafts in our evaluation, same price.",
  effectiveOn: "2027-01-05",
  evaluation: { file: "2026-12-04-claude-sonnet-5-5.json", passed: true, results: RESULTS },
};

describe("AI model change notices (AI-13)", () => {
  it("summarises the harness's results without per-label tables", () => {
    const r = summariseEvalResults(RESULTS);
    assert.deepEqual(r.datasets, ["tickets-v1", "rca-v1"]);
    assert.equal(r.summary["baseline.categorisation.categoryAccuracy"], 0.6875);
    assert.equal(r.summary["llm.rca.causeNamed"], 0.875);
    assert.ok(!Object.keys(r.summary).some((k) => k.includes("perLabel") || k.includes("errors")));
    assert.throws(() => summariseEvalResults({ ranAt: "x" }), /no scores/);
  });

  it("needs 30 days' notice, a passing evaluation, and keeps the results with the change", async () => {
    const { s, sent } = service();
    await assert.rejects(s.announce({ ...input, effectiveOn: "2026-12-20" }), /at least 30 days/);
    await assert.rejects(s.announce({ ...input, evaluation: { ...input.evaluation, passed: false } }), /did not pass/);
    const change = await s.announce({ ...input, notify: ["it@acme.test"] });
    assert.equal(change.id, "AIC-2026-001");
    assert.deepEqual(change.notified, ["it@acme.test"]);
    assert.match(sent[0]!.subject, /changes on 2027-01-05/);
    assert.deepEqual(await s.results(change.id), RESULTS);
    // An emergency may be sooner, with its reason recorded.
    const urgent = await s.announce({ ...input, toModel: "claude-sonnet-5-6", effectiveOn: "2026-12-06", emergencyReason: "Provider retires the model on 2026-12-07." });
    assert.equal(urgent.emergency?.reason, "Provider retires the model on 2026-12-07.");
  });

  it("shows customers upcoming notices with scores, not the raw file", async () => {
    const { s } = service();
    await s.announce(input);
    const { notices } = await s.notices();
    assert.equal(notices.length, 1);
    assert.equal(notices[0]!.upcoming, true);
    assert.equal(notices[0]!.evaluation.summary["baseline.rca.top1"], 0.875);
    assert.ok(!("results" in notices[0]!.evaluation));
  });

  it("flags a model switched without notice, or before its date", () => {
    const change = { status: "announced", feature: "rca-draft", fromModel: "a", toModel: "b", effectiveOn: "2027-01-05" } as ModelChange;
    assert.equal(policyCheck("a", [change], "2026-12-04").compliant, true);
    assert.equal(policyCheck("b", [change], "2026-12-04").compliant, false);
    assert.match(policyCheck("b", [change], "2026-12-04").message, /before its announced date/);
    assert.equal(policyCheck("b", [change], "2027-01-05").compliant, true);
    assert.equal(policyCheck("c", [change], "2027-01-05").compliant, false);
    assert.equal(policyCheck("anything", [], "2027-01-05").compliant, true);
  });

  it("can be withdrawn before it takes effect, not after", async () => {
    const { s } = service();
    const c = await s.announce(input);
    assert.equal((await s.withdraw(c.id)).status, "withdrawn");
    assert.equal((await s.notices()).notices.length, 0);
    const later = service("2027-02-01");
    const old = await later.s.announce({ ...input, effectiveOn: "2027-03-05" });
    const after = new AiNoticesService({ store: (later.s as unknown as { deps: { store: MemoryDocStore } }).deps.store, minNoticeDays: 30, productName: "x", now: () => new Date("2027-03-06T00:00:00Z") });
    await assert.rejects(after.withdraw(old.id), /already in effect/);
  });
});

describe("AI model change notices (routes)", async () => {
  const { send, ann, root } = await tenantApp();
  it("customers read notices; only the operator announces", async () => {
    assert.equal((await send("GET", "/api/ai/model-notices", ann)).statusCode, 200);
    assert.equal((await send("POST", "/api/platform/ai-model-changes", ann, input)).statusCode, 403);
    const made = await send("POST", "/api/platform/ai-model-changes", root, { ...input, effectiveOn: "2099-01-05" });
    assert.equal(made.statusCode, 201, made.body);
    const list = (await send("GET", "/api/platform/ai-model-changes", root)).json() as { running: { compliant: boolean }; changes: unknown[] };
    assert.equal(list.changes.length, 1);
    assert.equal(list.running.compliant, true);
    const seen = (await send("GET", "/api/ai/model-notices", ann)).json() as { notices: { toModel: string }[] };
    assert.equal(seen.notices[0]!.toModel, "claude-sonnet-5-5");
  });
});
