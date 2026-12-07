import { AppError } from "../../core/errors.js";
import { currentCaller, currentTenant, runAiReadOnly } from "../../core/request-context.js";
import type { AuditTrail } from "../../platform/audit-trail/audit-trail.js";
import type { ObjectDto, ObjectsService } from "../../platform/objects/objects.service.js";
import { str, toCaseLog } from "../../shared/ticket-mapping.js";
import type { RcaConfig } from "../../config/env.js";
import { auditEntry, buildRcaPrompt, promptFingerprint, parseDraft, RCA_DRAFT_SCHEMA, type LogEntry, type RcaContext, type RcaModel, type TicketText } from "./rca-ai.js";
import type { RcaEvidenceService } from "./rca-evidence.js";
import { DEFAULT_LOOKBACK_HOURS } from "./rca-scoring.js";
import { htmlToText } from "./text.js";
import type { RcaDraft, RcaEvidence, RcaEvidenceQuery } from "./problems.types.js";
import { createHash } from "node:crypto";

/** Where the audit line goes: the request's logger. */
export interface AuditLog {
  info(obj: unknown, msg?: string): void;
}

/** Linked incidents whose words go to the model; the evidence lists them all. */
const INCIDENT_TEXTS = 25;

function logOf(value: unknown): LogEntry[] {
  // Newest first, as iTop keeps them; authors are left out on purpose.
  return toCaseLog(value)
    .map((e) => ({ date: e.date, message: htmlToText(e.message) }))
    .filter((e) => e.message);
}

function ticketText(item: ObjectDto, privateLogs: boolean): TicketText {
  const f = item.fields;
  return {
    ref: str(f["ref"]),
    title: str(f["title"]),
    description: htmlToText(str(f["description"])),
    publicLog: logOf(f["public_log"]),
    ...(privateLogs ? { privateLog: logOf(f["private_log"]) } : {}),
  };
}

/**
 * Root-cause help on a problem: the rule-based evidence, and the AI draft
 * built on it when RCA_AI is configured.
 */
export class RcaService {
  constructor(
    private readonly evidenceService: RcaEvidenceService,
    private readonly objects: ObjectsService,
    private readonly config: RcaConfig,
    /** Absent without ANTHROPIC_API_KEY (or with RCA_AI=off). */
    private readonly model?: RcaModel,
    private readonly options: {
      /** Every AI request, with its outcome, goes here (AI-05). */
      auditTrail?: AuditTrail;
      /** RCA_AI_TIMEOUT_MS: the draft is abandoned after this long (AI-10). */
      timeoutMs?: number;
    } = {},
  ) {}

  /** The model's answer, or upstream_timeout once the deadline passes; the rest of the desk carries on. */
  private async withDeadline<T>(work: Promise<T>): Promise<T> {
    const ms = this.options.timeoutMs ?? 120_000;
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AppError("upstream_timeout", "The AI service took too long to answer. Write the analysis by hand, or try again later.")), ms);
      timer.unref?.();
    });
    try {
      return await Promise.race([work, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  get defaultLookbackHours(): number {
    return this.config.lookbackHours ?? DEFAULT_LOOKBACK_HOURS;
  }

  /** On when configured, and not turned off for the request's tenant. */
  aiEnabled(): boolean {
    if (!this.model || !this.config.ai) return false;
    const tenant = currentTenant();
    return !(tenant && this.config.ai.disabledTenants.includes(tenant.id));
  }

  evidence(problemId: string, query: Partial<RcaEvidenceQuery> = {}): Promise<RcaEvidence> {
    return this.evidenceService.gather(problemId, {
      lookbackHours: query.lookbackHours ?? this.defaultLookbackHours,
    });
  }

  /** The words of the problem and its first incidents, read as the caller. */
  private async context(evidence: RcaEvidence): Promise<RcaContext> {
    const privateLogs = this.config.ai?.privateLogs ?? false;
    const problem = await this.objects.get(
      "Problem",
      Number(evidence.problemId),
      `ref,title,description${privateLogs ? ",private_log" : ""}`,
    );
    const ids = evidence.linkedIncidents.slice(0, INCIDENT_TEXTS).map((i) => Number(i.id));
    const incidents = ids.length
      ? await this.objects.listAll(
          "Incident",
          {
            oql: `SELECT Incident WHERE id IN (${ids.join(",")})`,
            fields: `ref,title,description,public_log${privateLogs ? ",private_log" : ""}`,
          },
          ids.length,
        )
      : { items: [] };
    const order = new Map(ids.map((id, i) => [String(id), i]));
    return {
      problem: ticketText(problem, privateLogs),
      incidents: incidents.items
        .sort((a, b) => (order.get(String(a.id)) ?? 0) - (order.get(String(b.id)) ?? 0))
        .map((item) => ticketText(item, privateLogs)),
      omittedIncidents: Math.max(0, evidence.linkedIncidents.length - ids.length),
    };
  }

  /**
   * A draft for the problem manager to review. Saves nothing: the whole
   * request runs as AI work, in which the engine client refuses any write
   * (AI-04). The model is given no tools. The request and its result go to
   * the audit trail, whatever the outcome (AI-05).
   */
  async draft(problemId: string, query: Partial<RcaEvidenceQuery>, audit: AuditLog): Promise<RcaDraft> {
    if (!this.aiEnabled() || !this.model || !this.config.ai) {
      throw new AppError("forbidden", "Drafting with AI is not turned on here.");
    }
    const ai = this.config.ai;
    const model = this.model;
    const caller = currentCaller();
    const tenant = currentTenant();
    const record = (outcome: "ok" | "refused" | "error", detail: Record<string, unknown>, target?: string) =>
      this.options.auditTrail
        ?.record({
          category: "ai",
          action: "rca_draft",
          actor: caller?.login ?? "(service account)",
          ...(tenant ? { tenant: tenant.id } : {}),
          target: target ?? `Problem::${problemId}`,
          outcome,
          detail: { feature: "rca_draft", model: ai.model, tools: [], ...detail },
        })
        .catch(() => undefined);

    let fingerprint: string | undefined;
    let ref: string | undefined;
    try {
      const draft = await runAiReadOnly(async () => {
        const evidence = await this.evidence(problemId, query);
        ref = evidence.ref;
        const context = await this.context(evidence);
        const prompt = buildRcaPrompt(evidence, context);
        fingerprint = promptFingerprint(prompt);
        audit.info(
          auditEntry(prompt, {
            problemRef: evidence.ref,
            ...(caller ? { userId: caller.userId } : {}),
            ...(tenant ? { tenant: tenant.id } : {}),
            model: ai.model,
          }),
          "RCA draft requested from the AI service",
        );
        // No tools: the model can only answer in the draft's JSON shape.
        let answer;
        try {
          answer = await this.withDeadline(model.complete({ system: prompt.system, user: prompt.user, schema: { ...RCA_DRAFT_SCHEMA } }));
        } catch (error) {
          if (error instanceof AppError) throw error;
          // HA-09: the AI provider being down costs the draft, nothing else.
          audit.info({ event: "rca_ai_unavailable", problem: evidence.ref, err: String(error) }, "AI service unavailable");
          throw new AppError("upstream_unavailable", "The AI service is not answering right now. Try the draft again later.");
        }
        audit.info({ event: "rca_ai_response", problem: evidence.ref, model: answer.model, usage: answer.usage }, "RCA draft received");
        const parsed = parseDraft(answer, evidence, prompt.redactions);
        await record(
          "ok",
          {
            request: { problem: evidence.ref, promptSha256: fingerprint, characters: prompt.system.length + prompt.user.length, redactions: prompt.redactions },
            result: {
              confidence: parsed.confidence,
              citations: parsed.citations.map((c) => c.label ?? `${c.class}::${c.id}`).slice(0, 50),
              answerSha256: createHash("sha256").update(answer.text).digest("hex"),
              usage: answer.usage,
            },
          },
          `Problem::${problemId} (${evidence.ref})`,
        );
        return parsed;
      });
      return draft;
    } catch (error) {
      const code = error instanceof AppError ? error.code : "internal_error";
      await record(
        error instanceof AppError && (error.status === 401 || error.status === 403 || error.status === 404) ? "refused" : "error",
        { request: { ...(ref ? { problem: ref } : {}), ...(fingerprint ? { promptSha256: fingerprint } : {}) }, result: { error: code } },
      );
      throw error;
    }
  }
}
