import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bodyToItop, type RuleDto, type RuleInput } from "../src/platform/admin/notifications.service.js";
import { BaselineService, BASELINE_CONTRACT } from "../src/platform/baseline/baseline.service.js";
import {
  ARTICLES,
  bilingualText,
  CATALOG,
  NOTIFICATION_TEMPLATES,
  priorityOf,
  PRIORITY_MATRIX,
  SLA_TEMPLATES,
} from "../src/platform/baseline/content.js";
import { holidayDates, presetById } from "../src/modules/business-hours/regional.js";
import { workingSeconds } from "../src/modules/business-hours/working-time.js";
import { TranslationsService } from "../src/platform/translations/translations.service.js";
import type { ItopResult } from "../src/itop/types.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";

/**
 * FUN-04: the baseline applied to an empty installation, then a full
 * incident on it. SUP-06: known-issue articles. FUN-06: Arabic fields and
 * bilingual notification texts.
 *
 * MiniItop keeps records in memory and answers the REST verbs the baseline
 * and the incident flow use, with the WHERE forms they send
 * (field = 'text' / field = number, joined by AND).
 */
type Row = Record<string, unknown> & { id: number };

const INCIDENT_LIFECYCLE: Record<string, Record<string, string>> = {
  new: { ev_assign: "assigned" },
  assigned: { ev_resolve: "resolved", ev_pending: "pending" },
  pending: { ev_assign: "assigned" },
  resolved: { ev_close: "closed", ev_reopen: "assigned" },
};

class MiniItop {
  readonly tables = new Map<string, Row[]>();
  readonly writes: Array<{ verb: string; cls: string }> = [];
  private nextId = 1;

  rows(cls: string): Row[] {
    if (!this.tables.has(cls)) this.tables.set(cls, []);
    return this.tables.get(cls)!;
  }

  private select(cls: string, key: unknown): Row[] {
    if (typeof key === "number") return this.rows(cls).filter((r) => r.id === key);
    const oql = String(key);
    const where = /\bWHERE\s+(.+)$/i.exec(oql)?.[1];
    if (!where) return [...this.rows(cls)];
    const conds: Array<{ field: string; value: string | number }> = [];
    const cond = /\s*(\w+)\s*=\s*(?:'((?:[^'\\]|\\.)*)'|(\d+))\s*(AND\s+|$)/iy;
    for (let m = cond.exec(where); m; m = cond.exec(where)) {
      conds.push({ field: m[1]!, value: m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : Number(m[3]) });
      if (!m[4]) break;
    }
    if (cond.lastIndex !== where.length) throw new Error(`MiniItop cannot read "${where}"`);
    return this.rows(cls).filter((r) => conds.every((c) => String(r[c.field]) === String(c.value)));
  }

  private result(cls: string, rows: Row[]): ItopResult {
    const objects: Record<string, unknown> = {};
    for (const r of rows) objects[`${cls}::${r.id}`] = { code: 0, message: "", class: cls, key: r.id, fields: { ...r } };
    return { code: 0, message: "", objects } as ItopResult;
  }

  async call(verb: string, params: Record<string, unknown>): Promise<ItopResult> {
    const cls = String(params["class"]);
    if (verb === "core/get") {
      const found = this.select(cls, params["key"]);
      const limit = Number(params["limit"] ?? 0);
      return this.result(cls, limit ? found.slice(0, limit) : found);
    }
    this.writes.push({ verb, cls });
    if (verb === "core/create") {
      const row: Row = { ...(params["fields"] as Record<string, unknown>), id: this.nextId++ };
      if (cls === "Incident") Object.assign(row, { status: "new", ref: `I-${String(row.id).padStart(6, "0")}` });
      this.rows(cls).push(row);
      return this.result(cls, [row]);
    }
    const [row] = this.select(cls, params["key"]);
    if (!row) return { code: 100, message: `${cls} not found` } as ItopResult;
    if (verb === "core/update") {
      Object.assign(row, params["fields"]);
      return this.result(cls, [row]);
    }
    if (verb === "core/apply_stimulus") {
      const to = INCIDENT_LIFECYCLE[String(row["status"])]?.[String(params["stimulus"])];
      if (!to) return { code: 100, message: `${String(params["stimulus"])} not allowed in ${String(row["status"])}` } as ItopResult;
      Object.assign(row, params["fields"], { status: to });
      return this.result(cls, [row]);
    }
    throw new Error(`MiniItop: no ${verb}`);
  }
}

class RecordedRules {
  readonly rules: RuleInput[] = [];
  constructor(private readonly fail?: string) {}
  async list(): Promise<RuleDto[]> {
    return this.rules.map((r, k) => ({ id: k + 1, name: r.name }) as RuleDto);
  }
  async create(input: RuleInput): Promise<RuleDto> {
    if (this.fail) throw new Error(this.fail);
    this.rules.push(input);
    return { id: this.rules.length, name: input.name } as RuleDto;
  }
}

function fresh(options: { orgs?: number; failRules?: string } = {}) {
  const itop = new MiniItop();
  for (let k = 0; k < (options.orgs ?? 1); k += 1) itop.rows("Organization").push({ id: 900 + k, name: `Org ${k}` });
  const translations = new TranslationsService(new MemoryDocStore());
  const rules = new RecordedRules(options.failRules);
  const baseline = new BaselineService(itop as never, translations, rules);
  return { itop, translations, rules, baseline };
}

describe("baseline content", () => {
  it("has SLA targets for every priority the matrix can give, for incidents and requests", () => {
    const priorities = new Set(Object.values(PRIORITY_MATRIX).flatMap((row) => Object.values(row)));
    for (const t of SLA_TEMPLATES) {
      for (const p of priorities) {
        for (const type of ["incident", "service_request"]) {
          for (const metric of ["tto", "ttr"]) {
            assert.ok(t.targets.some((s) => s.priority === p && s.requestType === type && s.metric === metric), `${t.key} P${p} ${type} ${metric}`);
          }
        }
      }
    }
    assert.equal(priorityOf("1", "1"), "1");
    assert.equal(priorityOf("3", "4"), "4");
  });

  it("puts tighter targets in Premium than in Standard and TTO before TTR", () => {
    const minutes = (v: number, u: string) => (u === "hours" ? v * 60 : v);
    const [standard, premium] = SLA_TEMPLATES;
    for (const s of standard!.targets) {
      const p = premium!.targets.find((x) => x.priority === s.priority && x.requestType === s.requestType && x.metric === s.metric)!;
      assert.ok(minutes(p.value, p.unit) <= minutes(s.value, s.unit));
    }
    for (const t of SLA_TEMPLATES) {
      for (const tto of t.targets.filter((s) => s.metric === "tto")) {
        const ttr = t.targets.find((s) => s.metric === "ttr" && s.priority === tto.priority && s.requestType === tto.requestType)!;
        assert.ok(minutes(tto.value, tto.unit) < minutes(ttr.value, ttr.unit));
      }
    }
  });

  it("has an Arabic text for every catalogue entry, article and template", () => {
    const arabic = /[؀-ۿ]/;
    for (const s of CATALOG) {
      assert.match(s.name.ar, arabic);
      for (const i of s.items) assert.match(i.name.ar, arabic);
    }
    for (const a of ARTICLES) for (const f of [a.title, a.summary, a.body]) assert.match(f.ar, arabic);
    for (const t of NOTIFICATION_TEMPLATES) assert.match(t.body.ar, arabic);
  });

  it("ships known-issue articles with a workaround (SUP-06)", () => {
    const known = ARTICLES.filter((a) => a.category === "known_issues");
    assert.ok(known.length >= 4);
    for (const a of known) {
      assert.match(a.body.en, /Workaround:/);
      assert.match(a.body.ar, /الحل البديل/);
      assert.doesNotMatch(`${a.title.en} ${a.body.en}`, /iTop/i, "customer-facing text never names the engine");
    }
  });
});

describe("applying the baseline", () => {
  it("fills an empty installation and links every service to its SLA through the contract", async () => {
    const { itop, baseline } = fresh();
    const report = await baseline.apply();
    assert.equal(report.orgId, 900);
    const targets = SLA_TEMPLATES.reduce((n, t) => n + t.targets.length, 0);
    const items = CATALOG.reduce((n, s) => n + s.items.length, 0);
    assert.deepEqual(report.created, {
      SLT: targets,
      SLA: SLA_TEMPLATES.length,
      ServiceFamily: 1,
      Service: CATALOG.length,
      ServiceSubcategory: items,
      CustomerContract: 1,
      FAQCategory: 3,
      FAQ: ARTICLES.length,
    });
    const [contract] = itop.rows("CustomerContract");
    assert.equal(contract!["name"], BASELINE_CONTRACT);
    const lines = contract!["services_list"] as Array<{ service_id: number; sla_id: number }>;
    assert.equal(lines.length, CATALOG.length);
    const accounts = itop.rows("Service").find((s) => s["name"] === "Accounts and access")!;
    const premium = itop.rows("SLA").find((s) => s["name"] === "Premium support")!;
    assert.equal(lines.find((l) => l.service_id === accounts.id)!.sla_id, premium.id);
    const premiumSlts = premium["slts_list"] as Array<{ slt_id: number }>;
    assert.equal(premiumSlts.length, 16);
  });

  it("creates nothing the second time", async () => {
    const { itop, baseline } = fresh();
    await baseline.apply();
    const writes = itop.writes.length;
    const again = await baseline.apply();
    assert.deepEqual(again.created, {});
    assert.equal(itop.writes.length, writes);
    assert.equal(again.notifications, "existing");
  });

  it("stores the Arabic fields next to the records (FUN-06)", async () => {
    const { itop, baseline, translations } = fresh();
    await baseline.apply();
    const svc = itop.rows("Service").find((s) => s["name"] === "Email and collaboration")!;
    assert.equal((await translations.get("Service", String(svc.id))).ar?.["name"], "البريد الإلكتروني والتعاون");
    const faqs = await translations.forClass("FAQ", "ar");
    assert.equal(Object.keys(faqs).length, ARTICLES.length);
    // A reader in Arabic gets Arabic names; one in English keeps the English.
    const rows = itop.rows("Service").map((s) => ({ id: String(s.id), name: String(s["name"]) }));
    const ar = await translations.overlay("Service", "ar", rows, (r) => r.id, { name: "name" });
    const en = await translations.overlay("Service", undefined, rows, (r) => r.id, { name: "name" });
    assert.ok(ar.every((r) => /[؀-ۿ]/.test(r.name)));
    assert.deepEqual(en, rows);
  });

  it("creates the bilingual notification rules on incidents and requests", async () => {
    const { baseline, rules } = fresh();
    const report = await baseline.apply();
    assert.equal(report.notifications, "created");
    assert.equal(rules.rules.length, NOTIFICATION_TEMPLATES.length * 2);
    assert.deepEqual([...new Set(rules.rules.map((r) => r.event.recordType))], ["Incident", "UserRequest"]);
    for (const r of rules.rules) {
      assert.match(r.email.subject, /^\[\{\{ref\}\}\]/, "a reply finds its ticket");
      assert.match(r.email.subject, /\|/);
      assert.match(r.email.body, /[؀-ۿ]/);
    }
  });

  it("adds only the missing rules when asked for the rules alone", async () => {
    const { baseline, rules, itop } = fresh();
    const first = await baseline.applyNotificationRules();
    assert.equal(first.created.length, NOTIFICATION_TEMPLATES.length * 2);
    assert.equal(itop.rows("FAQ").length, 0, "nothing else is touched");
    rules.rules.pop();
    const again = await baseline.applyNotificationRules();
    assert.equal(again.created.length, 1);
    assert.equal(again.existing.length, NOTIFICATION_TEMPLATES.length * 2 - 1);
  });

  it("still applies everything else when mail is not set up", async () => {
    const { baseline } = fresh({ failRules: "Set NOTIFICATION_FROM" });
    const report = await baseline.apply();
    assert.equal(report.notifications, "skipped");
    assert.match(report.notificationsNote ?? "", /NOTIFICATION_FROM/);
    assert.equal(report.created["FAQ"], ARTICLES.length);
  });

  it("asks which organisation when there are several", async () => {
    await assert.rejects(fresh({ orgs: 2 }).baseline.apply(), /more than one organisation/);
    const report = await fresh({ orgs: 2 }).baseline.apply({ orgId: 901 });
    assert.equal(report.orgId, 901);
  });
});

describe("a full incident on the baseline", () => {
  it("gets its SLA from the contract, runs new → assigned → resolved → closed, and notifies in both languages", async () => {
    const { itop, baseline, rules } = fresh();
    const report = await baseline.apply();

    // A user cannot sign in: "Accounts and access" → "I cannot sign in", impact 3 (one person), urgency 2.
    const serviceId = report.ids.services["Accounts and access"]!;
    const subId = report.ids.subcategories["I cannot sign in"]!;
    const priority = priorityOf("3", "2");
    assert.equal(priority, "3");
    const created = await itop.call("core/create", {
      class: "Incident",
      fields: { org_id: report.orgId, title: "Locked out", description: "MFA app lost", service_id: serviceId, servicesubcategory_id: subId, impact: "3", urgency: "2", priority },
    });
    const incident = Object.values(created.objects as unknown as Record<string, { key: number; fields: Row }>)[0]!;
    assert.equal(incident.fields["status"], "new");

    // The SLA: the contract line of its service → that SLA's targets for its priority.
    const contract = itop.rows("CustomerContract")[0]!;
    const line = (contract["services_list"] as Array<{ service_id: number; sla_id: number }>).find((l) => l.service_id === serviceId)!;
    const sla = itop.rows("SLA").find((s) => s.id === line.sla_id)!;
    assert.equal(sla["name"], "Premium support");
    const sltIds = new Set((sla["slts_list"] as Array<{ slt_id: number }>).map((l) => l.slt_id));
    const slts = itop.rows("SLT").filter((s) => sltIds.has(s.id) && s["priority"] === priority && s["request_type"] === "incident");
    const tto = slts.find((s) => s["metric"] === "tto")!;
    const ttr = slts.find((s) => s["metric"] === "ttr")!;
    assert.deepEqual([tto["value"], tto["unit"], ttr["value"], ttr["unit"]], [2, "hours", 24, "hours"]);

    // Its clock on the KSA week (FUN-07): opened Thursday 16:00, resolved Sunday 13:00 = 1 h + 5 h = 6 h, inside 24 h.
    const opened = Date.parse("2026-12-03T16:00:00+03:00");
    const resolved = Date.parse("2026-12-06T13:00:00+03:00");
    const spent = workingSeconds(opened, resolved, presetById("ksa-business")!.intervals, holidayDates("sa"), "Asia/Riyadh");
    assert.equal(spent, 6 * 3600);
    assert.ok(spent < Number(ttr["value"]) * 3600, "TTR met");

    // Lifecycle, with the notification rule each step fires.
    const fired: string[] = [];
    const onIncidents = rules.rules.filter((r) => r.event.recordType === "Incident");
    const fire = (state: string) => {
      for (const r of onIncidents) if (r.event.kind === "state_entered" && r.event.state === state) fired.push(r.name);
    };
    for (const r of onIncidents) if (r.event.kind === "created") fired.push(r.name);
    for (const [stimulus, fields, state] of [
      ["ev_assign", { agent_id: 7, team_id: 3 }, "assigned"],
      ["ev_resolve", { resolution_code: "assistance", solution: "MFA reset" }, "resolved"],
      ["ev_close", {}, "closed"],
    ] as const) {
      const r = await itop.call("core/apply_stimulus", { class: "Incident", key: incident.key, stimulus, fields });
      assert.equal(r.code, 0, `${stimulus}: ${r.message}`);
      fire(state);
    }
    assert.equal(itop.rows("Incident")[0]!["status"], "closed");
    assert.deepEqual(fired, [
      "Ticket received (to the caller) [baseline]",
      "Ticket assigned (to the agent) [baseline]",
      "Ticket resolved (to the caller) [baseline]",
    ]);

    // The email body as sent: English paragraphs, then Arabic ones right to left.
    const resolvedRule = rules.rules.find((r) => r.event.state === "resolved")!;
    const html = bodyToItop(resolvedRule.email.body, "Incident", "https://desk.example.com");
    assert.match(html, /<p>Hello \$this->caller_id_friendlyname\$,<\/p>/);
    assert.match(html, /<p dir="rtl" style="text-align:right">مرحبًا \$this->caller_id_friendlyname\$،<\/p>/);
    assert.match(html, /records\/Incident\/\$this->id\$/);
    assert.equal(bilingualText(NOTIFICATION_TEMPLATES[0]!).subject, "[{{ref}}] We received your request | استلمنا طلبك");
  });
});
