import { AppError, badRequest, notFound } from "../../core/errors.js";
import { currentCaller } from "../../core/request-context.js";
import type { DocStore } from "../../shared/doc-store.js";
import type { Mailer } from "../auth/mailer.js";
import { addDays, daysBetween, formatDay } from "../orders/orders.js";

/**
 * AI model change notices (AI-13). Customers are told before the model
 * behind an AI feature changes, and every change keeps the evaluation that
 * justified it (the harness of AI-09, backend/eval: its results file is
 * stored with the change, whole, and summarised).
 *
 * The rule: a change takes effect at least AI_MODEL_NOTICE_DAYS (30) after
 * it is announced. An emergency change (a model withdrawn by its provider,
 * a security fix) may be shorter, with the reason recorded. The running
 * model is compared with the register at every read, so a model switched
 * in the environment without a notice shows up as out of policy.
 */
export const AI_FEATURES = ["rca-draft", "categorisation", "all"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export interface EvaluationRecord {
  /** The results file's name, e.g. 2026-12-04-claude-sonnet-5.json. */
  file: string;
  ranAt: string;
  datasets: string[];
  /** Every headline number of the run (accuracies, MRR), flattened: "llm.categorisation.categoryAccuracy". */
  summary: Record<string, number>;
  /** Did the candidate meet the bar to ship (docs/ai/evaluation.md)? Decided by whoever ran it. */
  passed: boolean;
  notes: string;
}

export interface ModelChange {
  /** AIC-2026-001 */
  id: string;
  feature: AiFeature;
  fromModel: string;
  toModel: string;
  /** What customers read. */
  reason: string;
  announcedAt: string;
  announcedBy: string;
  /** YYYY-MM-DD: the first day the new model answers. */
  effectiveOn: string;
  emergency?: { reason: string };
  evaluation: EvaluationRecord;
  status: "announced" | "withdrawn";
  withdrawnAt?: string;
  notified: string[];
}

export interface ChangeInput {
  feature: AiFeature;
  fromModel: string;
  toModel: string;
  reason: string;
  effectiveOn: string;
  emergencyReason?: string;
  evaluation: { file: string; passed: boolean; notes?: string; results?: unknown };
  /** Customer contacts to email the notice to; the in-app notice reaches every tenant regardless. */
  notify?: string[];
}

const KIND = "ai-model-change";
const RESULTS_KIND = "ai-eval-results";
const MAX_RESULTS_CHARS = 2_000_000;

/** The headline numbers of an AI-09 results file: numeric leaves, without per-label tables and error lists. */
export function summariseEvalResults(raw: unknown): { ranAt: string; datasets: string[]; summary: Record<string, number> } {
  if (!raw || typeof raw !== "object") throw new Error("The evaluation results must be the JSON the evaluation harness writes.");
  const r = raw as Record<string, unknown>;
  const summary: Record<string, number> = {};
  const walk = (v: unknown, path: string, depth: number) => {
    if (typeof v === "number" && Number.isFinite(v)) summary[path] = v;
    else if (v && typeof v === "object" && !Array.isArray(v) && depth < 4) {
      for (const [k, child] of Object.entries(v)) {
        if (["perLabel", "errors", "cases", "items"].includes(k)) continue;
        walk(child, path ? `${path}.${k}` : k, depth + 1);
      }
    }
  };
  for (const [k, v] of Object.entries(r)) if (!["ranAt", "datasets", "mode"].includes(k)) walk(v, k, 1);
  if (!Object.keys(summary).length) throw new Error("The evaluation results hold no scores.");
  return {
    ranAt: typeof r["ranAt"] === "string" ? r["ranAt"] : "",
    datasets: Array.isArray(r["datasets"]) ? r["datasets"].map(String) : [],
    summary,
  };
}

/** Whether the model running now is the one the register says should be. */
export function policyCheck(
  running: string | undefined,
  changes: ModelChange[],
  today: string,
): { model: string | null; expected: string | null; compliant: boolean; message: string } {
  const live = changes
    .filter((c) => c.status === "announced" && (c.feature === "rca-draft" || c.feature === "all"))
    .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
  const effective = live.filter((c) => c.effectiveOn <= today).at(-1);
  const pending = live.find((c) => c.effectiveOn > today);
  const expected = effective?.toModel ?? live[0]?.fromModel ?? null;
  if (!running) return { model: null, expected, compliant: true, message: "No AI model is configured." };
  if (!expected) return { model: running, expected: null, compliant: true, message: "No model change is registered; the running model is the baseline." };
  if (running === expected) {
    return {
      model: running,
      expected,
      compliant: true,
      message: pending ? `Runs ${running}; changes to ${pending.toModel} on ${pending.effectiveOn}.` : `Runs ${running}, as registered.`,
    };
  }
  if (pending && running === pending.toModel) {
    return { model: running, expected, compliant: false, message: `${running} is running before its announced date (${pending.effectiveOn}).` };
  }
  return { model: running, expected, compliant: false, message: `${running} is running but the register says ${expected}: announce the change first.` };
}

export class AiNoticesService {
  constructor(
    private readonly deps: {
      store: DocStore;
      minNoticeDays: number;
      /** The model the AI features use now (RCA_AI_MODEL). */
      runningModel?: string;
      mailer?: Mailer;
      productName: string;
      now?: () => Date;
    },
  ) {}

  private today(): string {
    return formatDay(this.deps.now?.() ?? new Date());
  }

  async list(): Promise<ModelChange[]> {
    return (await this.deps.store.list<ModelChange>("", KIND)).map((d) => d.body).reverse();
  }

  async get(id: string): Promise<ModelChange> {
    const doc = await this.deps.store.get<ModelChange>("", KIND, id);
    if (!doc) throw notFound(`No model change ${id}.`);
    return doc.body;
  }

  async results(id: string): Promise<unknown> {
    await this.get(id);
    return (await this.deps.store.get<unknown>("", RESULTS_KIND, id))?.body ?? null;
  }

  async status() {
    return policyCheck(this.deps.runningModel, await this.list(), this.today());
  }

  /** What a customer sees: announced changes still to come or from the last 90 days, without the raw results. */
  async notices() {
    const today = this.today();
    const items = (await this.list())
      .filter((c) => c.status === "announced" && daysBetween(c.effectiveOn, today) <= 90)
      .map(({ id, feature, fromModel, toModel, reason, announcedAt, effectiveOn, emergency, evaluation }) => ({
        id,
        feature,
        fromModel,
        toModel,
        reason,
        announcedAt,
        effectiveOn,
        upcoming: effectiveOn > today,
        ...(emergency ? { emergency: true } : {}),
        evaluation: { ranAt: evaluation.ranAt, datasets: evaluation.datasets, passed: evaluation.passed, summary: evaluation.summary },
      }));
    return { notices: items };
  }

  async announce(input: ChangeInput): Promise<ModelChange> {
    const today = this.today();
    if (input.fromModel === input.toModel) throw badRequest("The new model is the same as the old one.");
    const earliest = addDays(today, this.deps.minNoticeDays);
    if (input.effectiveOn < earliest && !input.emergencyReason?.trim()) {
      throw badRequest(`A model change takes effect at least ${this.deps.minNoticeDays} days after it is announced (on or after ${earliest}), unless it is an emergency with a reason.`);
    }
    if (input.effectiveOn < today) throw badRequest("A change cannot take effect in the past.");
    if (!input.evaluation.passed && !input.emergencyReason?.trim()) {
      throw new AppError("conflict", "The evaluation did not pass: a model that misses the bar is not announced (docs/ai/evaluation.md).");
    }
    const raw = JSON.stringify(input.evaluation.results ?? null);
    if (raw.length > MAX_RESULTS_CHARS) throw badRequest("The evaluation results file is too large (2 MB at most).");
    let summary: ReturnType<typeof summariseEvalResults>;
    try {
      summary = summariseEvalResults(input.evaluation.results);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
    const year = today.slice(0, 4);
    const existing = await this.deps.store.list<ModelChange>("", KIND, `AIC-${year}-`);
    const id = `AIC-${year}-${String(existing.length + 1).padStart(3, "0")}`;
    const by = currentCaller()?.login ?? "";
    const change: ModelChange = {
      id,
      feature: input.feature,
      fromModel: input.fromModel,
      toModel: input.toModel,
      reason: input.reason,
      announcedAt: new Date().toISOString(),
      announcedBy: by,
      effectiveOn: input.effectiveOn,
      ...(input.emergencyReason?.trim() ? { emergency: { reason: input.emergencyReason.trim() } } : {}),
      evaluation: { file: input.evaluation.file, ...summary, passed: input.evaluation.passed, notes: input.evaluation.notes ?? "" },
      status: "announced",
      notified: [],
    };
    await this.deps.store.put("", RESULTS_KIND, id, input.evaluation.results, by);
    if (this.deps.mailer && input.notify?.length) {
      const subject = `${this.deps.productName}: the AI model behind ${input.feature} changes on ${input.effectiveOn}`;
      const text = [
        "Hello,",
        "",
        `On ${input.effectiveOn} the AI model behind ${input.feature} changes from ${input.fromModel} to ${input.toModel}.`,
        input.reason,
        `It was evaluated on ${summary.datasets.join(", ") || "our test sets"} before this notice; administrators can see the scores in the product (Administration > AI model changes).`,
        "",
        "Nothing needs to be done on your side. Reply to this email with any question.",
      ].join("\n");
      for (const to of input.notify) {
        await this.deps.mailer.send({ to, subject, text, html: text.split("\n").map((l) => (l ? `<p>${l.replace(/</g, "&lt;")}</p>` : "")).join("") });
        change.notified.push(to);
      }
    }
    await this.deps.store.put("", KIND, id, change, by);
    return change;
  }

  async withdraw(id: string): Promise<ModelChange> {
    const change = await this.get(id);
    if (change.effectiveOn <= this.today()) throw new AppError("conflict", "This change is already in effect; announce a change back instead.");
    const updated: ModelChange = { ...change, status: "withdrawn", withdrawnAt: new Date().toISOString() };
    await this.deps.store.put("", KIND, id, updated, currentCaller()?.login ?? "");
    return updated;
  }
}
