import { AppError, badRequest, notFound } from "../../core/errors.js";
import { currentCaller, runAsServiceAccount, runUnscoped } from "../../core/request-context.js";
import type { ItopClient, Logger } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import { quoteString } from "../../itop/oql.js";
import type { DocStore } from "../../shared/doc-store.js";
import type { Mailer } from "../auth/mailer.js";
import type { FeatureFlags } from "../feature-flags/feature-flags.js";
import type { LicenceIssuer } from "../orders/orders.service.js";
import { addDays, daysBetween, formatDay } from "../orders/orders.js";
import { validateTenants, type Tenant, type TenantStore } from "../tenancy/tenant.store.js";

const EVAL_KIND = "evaluation";
/** Longest an evaluation can run, extensions included. */
const MAX_TOTAL_DAYS = 60;
/** The contact is told this many days before the end. */
const WARN_DAYS = 7;

export interface Evaluation {
  tenantId: string;
  company: string;
  contactEmail: string;
  startedAt: string;
  /** YYYY-MM-DD: the last day it works. */
  expiresOn: string;
  status: "active" | "expired" | "converted";
  licenceId?: string;
  demoData: { created: number; failed: string[] };
  warnedAt?: string;
  expiredAt?: string;
  createdBy: string;
}

export interface EvaluationInput {
  tenantId: string;
  company: string;
  domains: string[];
  contactEmail: string;
  /** Load demo data (people, a team, a service, tickets). Default true. */
  demoData?: boolean;
}

export interface SweepResult {
  today: string;
  dryRun: boolean;
  warned: string[];
  expired: string[];
}

/** What a demo tenant starts with: made-up people, a team, a service and a few tickets. */
export const DEMO = {
  people: [
    ["Layla", "Haddad", "IT Manager"],
    ["Omar", "Farouk", "Service Desk Agent"],
    ["Sara", "Nasser", "Finance Officer"],
    ["Yousef", "Karim", "Sales Executive"],
  ],
  team: "Service Desk",
  service: "IT Support",
  subcategories: [
    ["Laptop or desktop problem", "incident"],
    ["New user account", "service_request"],
    ["Software installation", "service_request"],
  ],
  incidents: [
    ["Email not syncing on phone", "3"],
    ["VPN drops every few minutes", "2"],
    ["Printer on floor 3 offline", "4"],
  ],
  requests: [
    ["Access to the finance shared folder", "4"],
    ["New laptop for a joiner", "3"],
  ],
} as const;

/**
 * Evaluation tenants (SAS-05): a prospect gets a tenant of their own with
 * demo data and an evaluation licence for EVALUATION_DAYS (30). A week
 * before the end the contact is told; on the day after, the tenant is
 * switched off (status disabled: nobody can sign in to it). Its data stays
 * until the operator converts it to a customer (an order for the same
 * tenant) or deletes it with the contract-end procedure (BKP-14).
 */
export class EvaluationsService {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly deps: {
      store: DocStore;
      tenants: TenantStore;
      client: ItopClient;
      flags: FeatureFlags;
      tenancy: boolean;
      days: number;
      issuer?: LicenceIssuer;
      mailer?: Mailer;
      productName: string;
      logger?: Logger;
      now?: () => Date;
    },
  ) {}

  private today(): string {
    return formatDay(this.deps.now?.() ?? new Date());
  }

  async list(): Promise<Evaluation[]> {
    return (await this.deps.store.list<Evaluation>("", EVAL_KIND)).map((d) => ({ ...d.body, daysLeft: daysBetween(this.today(), d.body.expiresOn) }));
  }

  async get(tenantId: string): Promise<Evaluation> {
    const doc = await this.deps.store.get<Evaluation>("", EVAL_KIND, tenantId);
    if (!doc) throw notFound(`No evaluation for tenant ${tenantId}.`);
    return doc.body;
  }

  /** As the service account and on no tenant: the operator sets up a tenant that is not theirs. */
  private asPlatform<T>(fn: () => Promise<T>): Promise<T> {
    return runUnscoped(() => runAsServiceAccount(fn));
  }

  private async create(cls: string, fields: Record<string, unknown>): Promise<number> {
    const r = await this.deps.client.call("core/create", { class: cls, fields, comment: "Evaluation demo data", output_fields: "id" });
    return normalizeObjects(r.objects)[0]!.id;
  }

  async start(input: EvaluationInput): Promise<Evaluation> {
    if (!this.deps.tenancy) throw new AppError("conflict", "Evaluation tenants need TENANCY on.");
    const all = await this.deps.tenants.list();
    if (all.some((t) => t.id === input.tenantId)) throw new AppError("conflict", `Tenant ${input.tenantId} already exists.`);
    const draft: Tenant = { id: input.tenantId, name: `${input.company} (evaluation)`, status: "active", domains: input.domains.map((d) => d.toLowerCase()), orgIds: [999_999_999] };
    try {
      validateTenants([...all, draft]);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
    const by = currentCaller()?.login ?? "";
    const orgId = await this.asPlatform(async () => {
      const found = normalizeObjects(
        (await this.deps.client.call("core/get", { class: "Organization", key: `SELECT Organization WHERE name = ${quoteString(draft.name)}`, output_fields: "id" })).objects,
      );
      if (found.length) throw new AppError("conflict", `An organisation called "${draft.name}" already exists.`);
      return this.create("Organization", { name: draft.name, status: "active" });
    });
    const tenant: Tenant = { ...draft, orgIds: [orgId] };
    await this.deps.tenants.save(tenant);
    const today = this.today();
    let licenceId: string | undefined;
    if (this.deps.issuer) {
      try {
        licenceId = (
          await this.deps.issuer.issue({ customer: input.company, orderRef: `EVAL-${input.tenantId}`, tenantId: tenant.id, edition: "PRO", agents: 5, termYears: 1, validFrom: today, type: "evaluation", by })
        ).licenceId;
      } catch (err) {
        await this.deps.tenants.remove(tenant.id).catch(() => undefined);
        throw badRequest(`The evaluation licence could not be issued: ${(err as Error).message}`);
      }
    }
    const demoData = input.demoData === false ? { created: 0, failed: [] } : await this.seed(orgId, input.domains[0] ?? `${input.tenantId}.example`);
    const evaluation: Evaluation = {
      tenantId: tenant.id,
      company: input.company,
      contactEmail: input.contactEmail,
      // The service's clock, as for every other date here: the 60-day limit counts from it.
      startedAt: (this.deps.now?.() ?? new Date()).toISOString(),
      expiresOn: addDays(today, this.deps.days - 1),
      status: "active",
      ...(licenceId ? { licenceId } : {}),
      demoData,
      createdBy: by,
    };
    await this.deps.store.put("", EVAL_KIND, tenant.id, evaluation, by);
    return evaluation;
  }

  /** Demo records in the new organisation. Best effort: what fails is listed, the rest stays. */
  async seed(orgId: number, domain: string): Promise<{ created: number; failed: string[] }> {
    let created = 0;
    const failed: string[] = [];
    const attempt = async <T>(what: string, fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        const v = await fn();
        created++;
        return v;
      } catch (err) {
        failed.push(`${what}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const mailDomain = domain;
    await this.asPlatform(async () => {
      const people: number[] = [];
      for (const [first, last, fn] of DEMO.people) {
        const id = await attempt(`person ${first} ${last}`, () =>
          this.create("Person", { first_name: first, name: last, function: fn, org_id: orgId, email: `${first.toLowerCase()}.${last.toLowerCase()}@${mailDomain}`, status: "active" }),
        );
        if (id) people.push(id);
      }
      const teamId = await attempt("team", () => this.create("Team", { name: DEMO.team, org_id: orgId, status: "active" }));
      const serviceId = await attempt("service", () => this.create("Service", { name: DEMO.service, org_id: orgId, status: "production" }));
      if (serviceId) {
        for (const [name, type] of DEMO.subcategories) {
          await attempt(`subcategory ${name}`, () => this.create("ServiceSubcategory", { name, request_type: type, service_id: serviceId, status: "production" }));
        }
      }
      const caller = people[2] ?? people[0];
      for (const [title, priority] of DEMO.incidents) {
        await attempt(`incident ${title}`, () =>
          this.create("Incident", { title, description: `${title}. (Demo data.)`, org_id: orgId, ...(caller ? { caller_id: caller } : {}), impact: "3", urgency: priority, ...(teamId ? { team_id: teamId } : {}) }),
        );
      }
      for (const [title, priority] of DEMO.requests) {
        await attempt(`request ${title}`, () =>
          this.create("UserRequest", { title, description: `${title}. (Demo data.)`, org_id: orgId, ...(caller ? { caller_id: caller } : {}), impact: "3", urgency: priority, ...(serviceId ? { service_id: serviceId } : {}) }),
        );
      }
    });
    return { created, failed };
  }

  /** More days, up to 60 in all. */
  async extend(tenantId: string, days: number): Promise<Evaluation> {
    const e = await this.get(tenantId);
    if (e.status === "converted") throw new AppError("conflict", "This evaluation became a customer.");
    const next = addDays(e.expiresOn, days);
    if (daysBetween(e.startedAt.slice(0, 10), next) + 1 > MAX_TOTAL_DAYS) throw badRequest(`An evaluation lasts at most ${MAX_TOTAL_DAYS} days in all.`);
    const updated: Evaluation = { ...e, expiresOn: next, status: "active" };
    delete updated.warnedAt;
    if (e.status === "expired") await this.setTenantStatus(tenantId, "active");
    await this.deps.store.put("", EVAL_KIND, tenantId, updated, currentCaller()?.login ?? "");
    return updated;
  }

  /** The prospect bought: the evaluation stops expiring (the order creates its licence). */
  async convert(tenantId: string): Promise<Evaluation> {
    const e = await this.get(tenantId);
    const updated: Evaluation = { ...e, status: "converted" };
    if (e.status === "expired") await this.setTenantStatus(tenantId, "active");
    await this.deps.store.put("", EVAL_KIND, tenantId, updated, currentCaller()?.login ?? "");
    return updated;
  }

  private async setTenantStatus(tenantId: string, status: Tenant["status"]): Promise<void> {
    const t = (await this.deps.tenants.list()).find((x) => x.id === tenantId);
    if (t) await this.deps.tenants.save({ ...t, status });
  }

  /** Warns those ending within a week, switches off those past their last day. */
  async sweep(dryRun: boolean): Promise<SweepResult> {
    const today = this.today();
    const result: SweepResult = { today, dryRun, warned: [], expired: [] };
    for (const doc of await this.deps.store.list<Evaluation>("", EVAL_KIND)) {
      const e = doc.body;
      if (e.status !== "active") continue;
      const left = daysBetween(today, e.expiresOn);
      if (left < 0) {
        result.expired.push(e.tenantId);
        if (!dryRun) {
          await this.setTenantStatus(e.tenantId, "disabled");
          await this.deps.store.put("", EVAL_KIND, e.tenantId, { ...e, status: "expired", expiredAt: new Date().toISOString() }, "evaluations");
        }
      } else if (left <= WARN_DAYS && !e.warnedAt) {
        result.warned.push(e.tenantId);
        if (!dryRun) {
          if (this.deps.mailer) {
            const subject = `${this.deps.productName}: your evaluation ends on ${e.expiresOn}`;
            const text = `Hello,\n\nThe ${this.deps.productName} evaluation for ${e.company} ends on ${e.expiresOn}. After that day it is switched off; your data is kept for a while, so buying it keeps everything you set up.\n\nReply to this email to talk to us about a subscription or a longer evaluation.`;
            await this.deps.mailer.send({ to: e.contactEmail, subject, text, html: text.split("\n\n").map((p) => `<p>${p}</p>`).join("") });
          }
          await this.deps.store.put("", EVAL_KIND, e.tenantId, { ...e, warnedAt: new Date().toISOString() }, "evaluations");
        }
      }
    }
    return result;
  }

  startTimer(intervalMs: number): void {
    if (!intervalMs || this.timer) return;
    this.timer = setInterval(() => {
      void (async () => {
        if (!(await this.deps.flags.isEnabled("evaluation_tenants", ""))) return;
        const r = await this.sweep(false);
        if (r.warned.length || r.expired.length) this.deps.logger?.warn({ result: r }, "evaluation sweep");
      })().catch((err: unknown) => this.deps.logger?.error({ err }, "evaluation sweep failed"));
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
