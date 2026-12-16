import { badRequest } from "../../core/errors.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import { oqlString } from "../../shared/ticket-mapping.js";
import type { RuleDto, RuleInput } from "../admin/notifications.service.js";
import type { TranslationsService } from "../translations/translations.service.js";
import {
  ARTICLES,
  bilingualText,
  CATALOG,
  FAQ_CATEGORIES,
  NOTIFICATION_RECORD_TYPES,
  NOTIFICATION_TEMPLATES,
  SERVICE_FAMILY,
  SLA_TEMPLATES,
  targetName,
} from "./content.js";

/**
 * Applies the baseline (content.ts) to an installation (FUN-04): service
 * family, services and request types, SLA targets and SLAs, a support
 * contract tying the services to their SLA for the main organisation, help
 * articles (known issues included, SUP-06), Arabic second-language fields
 * (FUN-06) and, when mail is set up, the bilingual notification rules.
 *
 * Idempotent: every record is looked up by name first and only what is
 * missing is created, so it runs safely on every start of a fresh
 * installation, and again after an upgrade adds baseline content. Records an
 * administrator changed or deleted are not brought back while one of the
 * same name exists; deleted ones are recreated.
 */

export interface BaselineReport {
  orgId: number;
  created: Record<string, number>;
  existing: Record<string, number>;
  translations: number;
  notifications: "created" | "existing" | "skipped";
  notificationsNote?: string;
  /** Ids of what the baseline is made of, for the full-incident test and the admin screen. */
  ids: { contractId: number; services: Record<string, number>; subcategories: Record<string, number>; slas: Record<string, number> };
}

/** The notification screen's service, narrowed to what the baseline uses. */
export interface NotificationRules {
  list(): Promise<RuleDto[]>;
  create(input: RuleInput): Promise<RuleDto>;
}

const COMMENT = "Baseline configuration";
export const BASELINE_CONTRACT = "Baseline support contract";

type Fields = Record<string, unknown>;

export class BaselineService {
  constructor(
    private readonly client: ItopClient,
    private readonly translations: TranslationsService,
    private readonly notifications?: NotificationRules,
  ) {}

  private report!: BaselineReport;

  private async find(cls: string, where: string): Promise<number | undefined> {
    const result = await this.client.call(
      "core/get",
      { class: cls, key: `SELECT ${cls} WHERE ${where}`, output_fields: "id", limit: 1 },
      { asService: true },
    );
    return normalizeObjects(result.objects)[0]?.id;
  }

  /** The record matching `where`, made from `fields` when there is none. */
  private async ensure(cls: string, where: string, fields: Fields): Promise<number> {
    const found = await this.find(cls, where);
    if (found !== undefined) {
      this.report.existing[cls] = (this.report.existing[cls] ?? 0) + 1;
      return found;
    }
    const result = await this.client.call(
      "core/create",
      { class: cls, fields, comment: COMMENT, output_fields: "id" },
      { asService: true },
    );
    const id = normalizeObjects(result.objects)[0]?.id;
    if (id === undefined) throw new Error(`Creating the baseline ${cls} returned no id.`);
    this.report.created[cls] = (this.report.created[cls] ?? 0) + 1;
    return id;
  }

  private async translate(cls: string, id: number, fields: Record<string, string>): Promise<void> {
    await this.translations.set(cls, String(id), "ar", fields);
    this.report.translations += 1;
  }

  /** The organisation to configure: the one given, or the only one there is. */
  private async organisation(orgId?: number): Promise<number> {
    if (orgId) return orgId;
    const result = await this.client.call(
      "core/get",
      { class: "Organization", key: "SELECT Organization", output_fields: "id", limit: 2 },
      { asService: true },
    );
    const orgs = normalizeObjects(result.objects);
    if (orgs.length !== 1) {
      throw badRequest("There is more than one organisation: say which one the baseline is for (orgId, or ITOP_DEFAULT_ORG_ID).");
    }
    return orgs[0]!.id;
  }

  async apply(options: { orgId?: number; notifications?: boolean } = {}): Promise<BaselineReport> {
    const orgId = await this.organisation(options.orgId);
    this.report = {
      orgId,
      created: {},
      existing: {},
      translations: 0,
      notifications: "skipped",
      ids: { contractId: 0, services: {}, subcategories: {}, slas: {} },
    };
    const q = (s: string) => `'${oqlString(s)}'`;

    // SLA targets and SLAs.
    const slaIds: Record<string, number> = {};
    for (const template of SLA_TEMPLATES) {
      const sltIds: number[] = [];
      for (const target of template.targets) {
        const name = targetName(template, target);
        sltIds.push(
          await this.ensure("SLT", `name = ${q(name)}`, {
            name,
            priority: target.priority,
            request_type: target.requestType,
            metric: target.metric,
            value: target.value,
            unit: target.unit,
          }),
        );
      }
      const slaId = await this.ensure("SLA", `name = ${q(template.name)} AND org_id = ${orgId}`, {
        name: template.name,
        org_id: orgId,
        description: template.description,
        slts_list: sltIds.map((slt_id) => ({ slt_id })),
      });
      slaIds[template.key] = slaId;
      this.report.ids.slas[template.key] = slaId;
      await this.translate("SLA", slaId, { name: template.nameAr });
    }

    // Catalogue.
    const familyId = await this.ensure("ServiceFamily", `name = ${q(SERVICE_FAMILY.en)}`, { name: SERVICE_FAMILY.en });
    await this.translate("ServiceFamily", familyId, { name: SERVICE_FAMILY.ar });
    const contractLines: Array<{ service_id: number; sla_id: number }> = [];
    for (const service of CATALOG) {
      const serviceId = await this.ensure("Service", `name = ${q(service.name.en)} AND org_id = ${orgId}`, {
        name: service.name.en,
        org_id: orgId,
        servicefamily_id: familyId,
        description: service.description.en,
        status: "production",
      });
      this.report.ids.services[service.name.en] = serviceId;
      await this.translate("Service", serviceId, { name: service.name.ar, description: service.description.ar });
      contractLines.push({ service_id: serviceId, sla_id: slaIds[service.sla]! });
      for (const it of service.items) {
        const subId = await this.ensure("ServiceSubcategory", `name = ${q(it.name.en)} AND service_id = ${serviceId}`, {
          name: it.name.en,
          service_id: serviceId,
          request_type: it.requestType,
          description: it.description.en,
          status: "production",
        });
        this.report.ids.subcategories[it.name.en] = subId;
        await this.translate("ServiceSubcategory", subId, { name: it.name.ar, description: it.description.ar });
      }
    }

    // The contract that gives the services their SLA (without one, tickets get no deadlines).
    this.report.ids.contractId = await this.ensure("CustomerContract", `name = ${q(BASELINE_CONTRACT)} AND org_id = ${orgId}`, {
      name: BASELINE_CONTRACT,
      org_id: orgId,
      provider_id: orgId,
      status: "production",
      description: "Made by the baseline configuration: every baseline service with its SLA.",
      services_list: contractLines,
    });

    // Knowledge.
    const categoryIds: Record<string, number> = {};
    for (const [key, name] of Object.entries(FAQ_CATEGORIES)) {
      categoryIds[key] = await this.ensure("FAQCategory", `name = ${q(name.en)}`, { name: name.en });
      await this.translate("FAQCategory", categoryIds[key]!, { name: name.ar });
    }
    for (const a of ARTICLES) {
      const html = (text: string) =>
        text
          .split(/\n{2,}/)
          .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`)
          .join("");
      const id = await this.ensure("FAQ", `title = ${q(a.title.en)}`, {
        title: a.title.en,
        summary: a.summary.en,
        description: html(a.body.en),
        category_id: categoryIds[a.category],
        key_words: a.keywords,
      });
      await this.translate("FAQ", id, { title: a.title.ar, summary: a.summary.ar, description: html(a.body.ar) });
    }

    if (options.notifications !== false) await this.applyNotifications();
    return this.report;
  }

  /**
   * Only the ready-made notification rules, for an installation that has its
   * own SLAs and catalogue. Safe to repeat; a rule that exists (by name) is
   * left as it is, so edits and rules switched off stay so.
   */
  async applyNotificationRules(): Promise<{ created: string[]; existing: string[] }> {
    if (!this.notifications) throw badRequest("Notification rules are not available on this server.");
    const existing = new Set((await this.notifications.list()).map((r) => r.name));
    const report = { created: [] as string[], existing: [] as string[] };
    for (const { recordType, suffix } of NOTIFICATION_RECORD_TYPES) {
      for (const t of NOTIFICATION_TEMPLATES) {
        const name = `${t.name} ${suffix}`;
        if (existing.has(name)) {
          report.existing.push(name);
          continue;
        }
        const text = bilingualText(t);
        await this.notifications.create({
          name,
          event: { recordType, ...t.event },
          email: { to: [{ kind: t.recipient }], cc: [], subject: text.subject, body: text.body, status: "on" },
          inApp: { on: t.recipient !== "caller", message: t.subject.en },
        });
        report.created.push(name);
      }
    }
    return report;
  }

  /** The bilingual notification rules; skipped (with the reason) when mail is not set up. */
  private async applyNotifications(): Promise<void> {
    if (!this.notifications) {
      this.report.notificationsNote = "Notification rules are not available on this server.";
      return;
    }
    try {
      const { created } = await this.applyNotificationRules();
      this.report.notifications = created.length ? "created" : "existing";
    } catch (error) {
      // Typically: no sender address or app address configured yet. The rest of the baseline stands.
      this.report.notifications = "skipped";
      this.report.notificationsNote = error instanceof Error ? error.message : String(error);
    }
  }
}
