import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import { quoteString } from "../../itop/oql.js";
import type { AssignmentRule } from "../../modules/dispatch/dispatch.types.js";
import type { Services } from "../../services.js";
import type { PackageItem } from "./package.js";

/**
 * One kind of configuration a package carries: how to read it here, and how
 * to write a package's version of it here. `apply` only adds and changes;
 * it never deletes what the package does not mention.
 */
export interface ConfigSection {
  id: string;
  label: string;
  /** What it covers, for the screen and the docs. */
  description: string;
  export(ctx: SectionContext): Promise<PackageItem[]>;
  /** Writes the items; returns one line per item it could not apply. */
  apply(items: PackageItem[], ctx: SectionContext): Promise<string[]>;
  /** Problems the import would meet, without writing anything (names that do not exist here). */
  check?(items: PackageItem[], ctx: SectionContext): Promise<string[]>;
}

export interface SectionContext {
  services: Services;
  names: NameResolver;
  /** The platform operator: may import what only an operator sets (feature flags). */
  operator: boolean;
  tenantId: string;
  by: string;
}

/** Ids to names and back, through the (tenant-scoped) client, cached per run. */
export class NameResolver {
  private readonly byId = new Map<string, string | undefined>();
  private readonly byName = new Map<string, number | undefined>();

  constructor(private readonly client: ItopClient) {}

  async name(cls: string, id: string | number | undefined): Promise<string | undefined> {
    if (id === undefined || id === "" || Number(id) <= 0) return undefined;
    const k = `${cls}:${id}`;
    if (!this.byId.has(k)) {
      const r = await this.client.call("core/get", { class: cls, key: `SELECT ${cls} WHERE id = ${Number(id)}`, output_fields: "name" });
      this.byId.set(k, normalizeObjects(r.objects)[0]?.fields["name"] as string | undefined);
    }
    return this.byId.get(k);
  }

  /** `where` narrows a name that is unique only within something (a subcategory within its service). */
  async id(cls: string, name: string | undefined, where = ""): Promise<number | undefined> {
    if (!name) return undefined;
    const k = `${cls}:${name}:${where}`;
    if (!this.byName.has(k)) {
      const r = await this.client.call("core/get", {
        class: cls,
        key: `SELECT ${cls} WHERE name = ${quoteString(name)}${where ? ` AND ${where}` : ""}`,
        output_fields: "id",
      });
      const rows = normalizeObjects(r.objects);
      this.byName.set(k, rows.length === 1 ? rows[0]!.id : undefined);
    }
    return this.byName.get(k);
  }
}

const one = (body: unknown): PackageItem[] => [{ key: "settings", body }];
const first = <T>(items: PackageItem[]): T | undefined => items.find((i) => i.key === "settings" || i.key === "rules")?.body as T | undefined;

/* Workflows ------------------------------------------------------------- */

const changeRules: ConfigSection = {
  id: "change-rules",
  label: "Change plans",
  description: "The plans each change type needs before Plan and Implement.",
  async export({ services }) {
    return [{ key: "rules", body: (await services.changes.getRules()).rules }];
  },
  async apply(items, { services }) {
    const rules = first<Parameters<Services["changes"]["saveRules"]>[0]>(items);
    if (rules) await services.changes.saveRules(rules);
    return [];
  },
};

const changeRisk: ConfigSection = {
  id: "change-risk",
  label: "Change risk questionnaire",
  description: "The risk questions per change type, their answers' scores and the thresholds.",
  async export({ services }) {
    return one((await services.changeRisk.getModel()).model);
  },
  async apply(items, { services }) {
    const model = first<Parameters<Services["changeRisk"]["saveModel"]>[0]>(items);
    if (model) await services.changeRisk.saveModel(model);
    return [];
  },
};

const autoClose: ConfigSection = {
  id: "auto-close",
  label: "Auto-close",
  description: "Whether resolved tickets close by themselves, after how long, and the reminder.",
  async export({ services }) {
    const { mailConfigured: _m, checkEveryMinutes: _c, updatedAt: _u, updatedBy: _b, lastRun: _l, ...settings } = await services.autoClose.get();
    return one(settings);
  },
  async apply(items, { services }) {
    const s = first<Parameters<Services["autoClose"]["save"]>[0]>(items);
    if (s) await services.autoClose.save(s);
    return [];
  },
};

const knowledgeSettings: ConfigSection = {
  id: "knowledge",
  label: "Knowledge reviews",
  description: "Who reviews articles and how often they come up for review.",
  async export({ services }) {
    const { reviewerProfiles, reviewIntervalDays } = await services.knowledge.getSettings();
    return one({ reviewerProfiles, reviewIntervalDays });
  },
  async apply(items, { services }) {
    const s = first<{ reviewerProfiles: string[]; reviewIntervalDays: number }>(items);
    if (s) await services.knowledge.saveSettings(s);
    return [];
  },
};

/** Assignment rules travel with names instead of ids. */
interface PortableRule extends Omit<AssignmentRule, "teamId" | "organizationId" | "serviceId" | "serviceSubcategoryId"> {
  team: string;
  organization?: string;
  service?: string;
  subcategory?: string;
}

async function portableRules(rules: AssignmentRule[], names: NameResolver): Promise<PortableRule[]> {
  return Promise.all(
    rules.map(async ({ teamId, organizationId, serviceId, serviceSubcategoryId, ...rest }) => {
      const organization = await names.name("Organization", organizationId);
      const service = await names.name("Service", serviceId);
      const subcategory = await names.name("ServiceSubcategory", serviceSubcategoryId);
      return {
        ...rest,
        team: (await names.name("Team", teamId)) ?? `#${teamId}`,
        ...(organization ? { organization } : {}),
        ...(service ? { service } : {}),
        ...(subcategory ? { subcategory } : {}),
      };
    }),
  );
}

async function localRules(rules: PortableRule[], names: NameResolver): Promise<{ rules: AssignmentRule[]; problems: string[] }> {
  const problems: string[] = [];
  const out: AssignmentRule[] = [];
  for (const { team, organization, service, subcategory, ...rest } of rules) {
    const teamId = await names.id("Team", team);
    const organizationId = organization ? await names.id("Organization", organization) : undefined;
    const serviceId = service ? await names.id("Service", service) : undefined;
    const subId = subcategory
      ? await names.id("ServiceSubcategory", subcategory, service ? `service_name = ${quoteString(service)}` : "")
      : undefined;
    const missing = [
      teamId === undefined ? `team "${team}"` : "",
      organization && organizationId === undefined ? `organisation "${organization}"` : "",
      service && serviceId === undefined ? `service "${service}"` : "",
      subcategory && subId === undefined ? `subcategory "${subcategory}"` : "",
    ].filter(Boolean);
    if (missing.length) {
      problems.push(`Rule "${rest.name}": no ${missing.join(", ")} here; the rule is left out.`);
      continue;
    }
    out.push({
      ...rest,
      teamId: String(teamId),
      ...(organizationId ? { organizationId: String(organizationId) } : {}),
      ...(serviceId ? { serviceId: String(serviceId) } : {}),
      ...(subId ? { serviceSubcategoryId: String(subId) } : {}),
    });
  }
  return { rules: out, problems };
}

const assignmentRules: ConfigSection = {
  id: "assignment-rules",
  label: "Assignment rules",
  description: "Which team new tickets go to, by type, organisation and service; teams and services named, not numbered.",
  async export({ services, names }) {
    const dto = await services.dispatch.getRules();
    return [{ key: "rules", body: { notifyTeam: dto.notifyTeam, rules: await portableRules(dto.rules, names) } }];
  },
  async check(items, { names }) {
    const body = first<{ rules: PortableRule[] }>(items);
    return body ? (await localRules(body.rules, names)).problems : [];
  },
  async apply(items, { services, names }) {
    const body = first<{ notifyTeam: boolean; rules: PortableRule[] }>(items);
    if (!body) return [];
    const { rules, problems } = await localRules(body.rules, names);
    await services.dispatch.saveRules({ notifyTeam: body.notifyTeam, rules });
    return problems;
  },
};

/* Forms ------------------------------------------------------------------ */

const requestForms: ConfigSection = {
  id: "request-forms",
  label: "Request forms",
  description: "The extra questions asked per catalogue service and subcategory.",
  async export({ services }) {
    const { services: catalogue } = await services.requestForms.catalogue();
    const items: PackageItem[] = [];
    for (const s of catalogue) {
      if (s.fieldCount > 0) items.push({ key: `service:${s.name}`, body: (await services.requestForms.get("service", s.id)).fields });
      for (const sub of s.subcategories) {
        if (sub.fieldCount > 0) {
          items.push({ key: `subcategory:${s.name}/${sub.name}`, body: (await services.requestForms.get("subcategory", sub.id)).fields });
        }
      }
    }
    return items;
  },
  async check(items, { services }) {
    const { targets } = await formTargets(services);
    return items.filter((i) => !targets.has(i.key)).map((i) => `${i.key.replace(":", " ")} is not in this catalogue; its form is left out.`);
  },
  async apply(items, { services }) {
    const { targets } = await formTargets(services);
    const problems: string[] = [];
    for (const item of items) {
      const target = targets.get(item.key);
      if (!target) {
        problems.push(`${item.key.replace(":", " ")} is not in this catalogue; its form is left out.`);
        continue;
      }
      await services.requestForms.save(target.scope, target.id, item.body as Parameters<Services["requestForms"]["save"]>[2]);
    }
    return problems;
  },
};

async function formTargets(services: Services) {
  const { services: catalogue } = await services.requestForms.catalogue();
  const targets = new Map<string, { scope: "service" | "subcategory"; id: number }>();
  for (const s of catalogue) {
    targets.set(`service:${s.name}`, { scope: "service", id: s.id });
    for (const sub of s.subcategories) targets.set(`subcategory:${s.name}/${sub.name}`, { scope: "subcategory", id: sub.id });
  }
  return { targets };
}

/* Service levels --------------------------------------------------------- */

const serviceLevels: ConfigSection = {
  id: "service-levels",
  label: "Service levels",
  description: "SLA targets (TTO/TTR per type and priority) and the SLAs that group them. Customer contracts are records, not configuration, and stay out.",
  async export({ services }) {
    const o = await services.serviceLevels.overview();
    const targetName = new Map(o.targets.map((t) => [t.id, t.name]));
    return [
      ...o.targets.map((t) => ({
        key: `target:${t.name}`,
        body: { requestType: t.requestType, priority: t.priority, metric: t.metric, value: t.value, unit: t.unit },
      })),
      ...o.slas.map((s) => ({
        key: `sla:${s.name}`,
        body: { description: s.description, provider: s.providerName, targets: s.targetIds.map((id) => targetName.get(id) ?? id).sort() },
      })),
    ];
  },
  async check(items, { names }) {
    const problems: string[] = [];
    for (const i of items.filter((x) => x.key.startsWith("sla:"))) {
      const provider = (i.body as { provider: string }).provider;
      if ((await names.id("Organization", provider)) === undefined) problems.push(`${i.key}: no organisation "${provider}" here; the SLA is left out.`);
    }
    return problems;
  },
  async apply(items, { services, names }) {
    const problems: string[] = [];
    const sl = services.serviceLevels;
    let o = await sl.overview();
    const targetId = (name: string) => o.targets.find((t) => t.name === name)?.id;
    for (const item of items.filter((i) => i.key.startsWith("target:"))) {
      const name = item.key.slice("target:".length);
      const input = { name, ...(item.body as object) } as Parameters<typeof sl.createTarget>[0];
      const id = targetId(name);
      if (id) await sl.updateTarget(id, input);
      else await sl.createTarget(input);
    }
    o = await sl.overview();
    for (const item of items.filter((i) => i.key.startsWith("sla:"))) {
      const name = item.key.slice("sla:".length);
      const body = item.body as { description: string; provider: string; targets: string[] };
      const providerId = await names.id("Organization", body.provider);
      if (providerId === undefined) {
        problems.push(`${item.key}: no organisation "${body.provider}" here; the SLA is left out.`);
        continue;
      }
      const ids = body.targets.map((t) => targetId(t)).filter((t): t is string => !!t);
      const input = { name, description: body.description, providerId: String(providerId), targetIds: ids };
      const existing = o.slas.find((s) => s.name === name);
      if (existing) await sl.updateSla(existing.id, input);
      else await sl.createSla(input);
    }
    return problems;
  },
};

/* The service catalogue -------------------------------------------------- */

interface PortableService {
  description: string;
  status: string;
  provider: string;
  family: string;
}
interface PortableSubcategory {
  description: string;
  status: string;
  requestType: string;
}

const catalogue: ConfigSection = {
  id: "catalogue",
  label: "Service catalogue",
  description: "Services (provider and family by name) and their subcategories.",
  async export({ services }) {
    const client = services.client;
    const svc = normalizeObjects(
      (await client.call("core/get", { class: "Service", key: "SELECT Service", output_fields: "name,description,status,organization_name,servicefamily_name" })).objects,
    );
    const subs = normalizeObjects(
      (await client.call("core/get", { class: "ServiceSubcategory", key: "SELECT ServiceSubcategory", output_fields: "name,description,status,request_type,service_name" })).objects,
    );
    const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
    return [
      ...svc.map((r) => ({
        key: `service:${s(r.fields["name"])}`,
        body: { description: s(r.fields["description"]), status: s(r.fields["status"]), provider: s(r.fields["organization_name"]), family: s(r.fields["servicefamily_name"]) } satisfies PortableService,
      })),
      ...subs.map((r) => ({
        key: `subcategory:${s(r.fields["service_name"])}/${s(r.fields["name"])}`,
        body: { description: s(r.fields["description"]), status: s(r.fields["status"]), requestType: s(r.fields["request_type"]) } satisfies PortableSubcategory,
      })),
    ];
  },
  async check(items, { names }) {
    const problems: string[] = [];
    for (const i of items.filter((x) => x.key.startsWith("service:"))) {
      const b = i.body as PortableService;
      if ((await names.id("Organization", b.provider)) === undefined) problems.push(`${i.key}: no organisation "${b.provider}" here; left out.`);
    }
    return problems;
  },
  async apply(items, { services, names }) {
    const client = services.client;
    const problems: string[] = [];
    for (const item of items.filter((i) => i.key.startsWith("service:"))) {
      const name = item.key.slice("service:".length);
      const b = item.body as PortableService;
      const orgId = await names.id("Organization", b.provider);
      if (orgId === undefined) {
        problems.push(`${item.key}: no organisation "${b.provider}" here; left out.`);
        continue;
      }
      const familyId = b.family ? await names.id("ServiceFamily", b.family) : undefined;
      if (b.family && familyId === undefined) problems.push(`${item.key}: no service family "${b.family}" here; saved without one.`);
      const fields = { name, description: b.description, status: b.status || "production", org_id: orgId, ...(familyId ? { servicefamily_id: familyId } : {}) };
      const id = await names.id("Service", name);
      if (id) await client.call("core/update", { class: "Service", key: id, fields, comment: "Configuration package import" });
      else await client.call("core/create", { class: "Service", fields, comment: "Configuration package import", output_fields: "id" });
    }
    const fresh = new NameResolver(client);
    for (const item of items.filter((i) => i.key.startsWith("subcategory:"))) {
      const [service, sub] = splitOnce(item.key.slice("subcategory:".length), "/");
      const b = item.body as PortableSubcategory;
      const serviceId = await fresh.id("Service", service);
      if (!serviceId) {
        problems.push(`${item.key}: service "${service}" is not here; left out.`);
        continue;
      }
      const fields = { name: sub, description: b.description, status: b.status || "production", request_type: b.requestType || "service_request", service_id: serviceId };
      const id = await fresh.id("ServiceSubcategory", sub, `service_id = ${serviceId}`);
      if (id) await client.call("core/update", { class: "ServiceSubcategory", key: id, fields, comment: "Configuration package import" });
      else await client.call("core/create", { class: "ServiceSubcategory", fields, comment: "Configuration package import", output_fields: "id" });
    }
    return problems;
  },
};

function splitOnce(text: string, sep: string): [string, string] {
  const at = text.indexOf(sep);
  return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + sep.length)];
}

/* Roles ------------------------------------------------------------------ */

const roles: ConfigSection = {
  id: "roles",
  label: "Roles",
  description: "The roles (profiles) this configuration relies on. Roles come with the product and cannot be created by an import: it checks they exist.",
  async export({ services }) {
    const rows = normalizeObjects(
      (await services.client.call("core/get", { class: "URP_Profiles", key: "SELECT URP_Profiles", output_fields: "name,description" })).objects,
    );
    return rows.map((r) => ({ key: `role:${String(r.fields["name"])}`, body: { description: String(r.fields["description"] ?? "") } }));
  },
  async check(items, ctx) {
    const here = new Set((await roles.export(ctx)).map((i) => i.key));
    return items.filter((i) => !here.has(i.key)).map((i) => `${i.key.slice(5)} does not exist here; roles cannot be created by an import.`);
  },
  async apply(items, ctx) {
    return (await roles.check!(items, ctx));
  },
};

/* Feature flags ---------------------------------------------------------- */

const featureFlags: ConfigSection = {
  id: "feature-flags",
  label: "Feature flags",
  description: "What is switched on for the tenant. Applied only by the platform operator.",
  async export({ services, tenantId }) {
    return [{ key: "flags", body: tenantId ? await services.featureFlags.stored(tenantId) : await services.featureFlags.stored("*") }];
  },
  async check(_items, { operator }) {
    return operator ? [] : ["Feature flags are set by the platform operator; this section will be skipped."];
  },
  async apply(items, { services, operator, tenantId, by }) {
    if (!operator) return ["Feature flags are set by the platform operator; skipped."];
    const flags = items.find((i) => i.key === "flags")?.body as Record<string, boolean> | undefined;
    if (flags) await services.featureFlags.set(tenantId || "*", flags, by);
    return [];
  },
};

/** In the order an import applies them: the catalogue before what names its services. */
export const SECTIONS: ConfigSection[] = [
  catalogue,
  serviceLevels,
  requestForms,
  changeRules,
  changeRisk,
  assignmentRules,
  autoClose,
  knowledgeSettings,
  roles,
  featureFlags,
];
