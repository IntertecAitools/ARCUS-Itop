import { AppError, badRequest, notFound } from "../../core/errors.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, type FlatObject } from "../../itop/normalize.js";
import { TEAM_LEADER_ROLE, TEAM_ROLE_CLASS } from "../../shared/team-roles.js";
import { oqlString, str } from "../../shared/ticket-mapping.js";
import {
  buildApprovers,
  buildStandIns,
  decisionFromItop,
  decisionToItop,
  parseApprovers,
  parseStandIns,
} from "./approval-rules.oql.js";
import type {
  ApprovalRuleDto,
  ApprovalRuleInput,
  ApprovalRuleOptions,
  Approver,
  Named,
  RequestType,
  RuleLevel,
  RuleLevelInput,
  StandIn,
} from "./approval-rules.types.js";

/**
 * Approval rules, as Combodo's approval extension keeps them: one
 * ApprovalRule each (up to two levels of approvers, as OQL), set on the
 * request types (ServiceSubcategory.approvalrule_id) whose requests need it.
 *
 * When a user request is created on such a subcategory, the extension builds
 * its approval from the rule as it is at that moment; requests already
 * raised, and approvals already running, do not change when a rule does.
 *
 * Administrators only (the routes are under /api/admin/), with their own
 * iTop rights. With tenancy on, ApprovalRule is platform configuration
 * (unknown to the published schema): the platform operator's, and the
 * customer's own administrators' while there is only one customer
 * (ONLY_CUSTOMER_RULES in platform/tenancy/scope-rules.ts).
 */

const COMMENT = "Approval rule edited in the platform";
const LEVELS = [1, 2] as const;
const LEVEL_FIELDS = ["rule", "default_approval", "timeout", "exit_condition", "substitute_query", "substitute_timeout"];
const RULE_FIELDS = [
  "id",
  "name",
  "description",
  "coveragewindow_id",
  "coveragewindow_name",
  ...LEVELS.flatMap((n) => LEVEL_FIELDS.map((f) => `level${n}_${f}`)),
].join(",");
const SUBCATEGORY_FIELDS = "id,name,service_name,request_type,status,approvalrule_id,approvalrule_name";
/** The longest time limit a level may have: a year of working hours is already far past any use. */
export const MAX_HOURS = 8760;

/**
 * iTop's answers when the extension is not installed: "Unknown class
 * 'ApprovalRule'", "class 'ApprovalRule' is not valid", or an unknown
 * `approvalrule_id` on ServiceSubcategory.
 */
const isExtensionMissing = (error: unknown) =>
  error instanceof AppError &&
  /(Unknown class '|class ')ApprovalRule'|Unknown (attribute|filter code)[^']*'?approvalrule_(id|name)|Unknown attribute approvalrule/i.test(
    error.message,
  );

const extensionMissing = () =>
  new AppError(
    "conflict",
    "This iTop has no approval rules: install Combodo's approval extensions (approval-base and " +
      "combodo-approval-extended; backend/README.md, \"Approvals\").",
    { details: { reason: "extension_missing" } },
  );

const key = (value: unknown): number => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

interface Subcategory extends RequestType {
  kind: string;
  status: string;
  ruleId: number;
  ruleName: string;
}

/** Kept parts of a rule's queries, by ref: "1:0" (level 1 approvers), "s2:0" (level 2 stand-ins). */
type KeptParts = Map<string, string>;

export class ApprovalRulesService {
  constructor(
    private readonly client: ItopClient,
    /** Whether notification emails can be sent (a sender is configured). */
    private readonly mailConfigured: boolean,
  ) {}

  private async rows(cls: string, oql: string, fields: string): Promise<FlatObject[]> {
    try {
      const result = await this.client.call("core/get", { class: cls, key: oql, output_fields: fields });
      return normalizeObjects(result.objects);
    } catch (error) {
      if (isExtensionMissing(error)) throw extensionMissing();
      throw error;
    }
  }

  private async write(verb: "core/create" | "core/update" | "core/delete", params: Record<string, unknown>) {
    try {
      return await this.client.call(verb, { ...params, comment: COMMENT });
    } catch (error) {
      if (isExtensionMissing(error)) throw extensionMissing();
      throw error;
    }
  }

  private async subcategories(): Promise<Subcategory[]> {
    const rows = await this.rows("ServiceSubcategory", "SELECT ServiceSubcategory", SUBCATEGORY_FIELDS);
    return rows.map((r) => ({
      id: r.id,
      name: str(r.fields["name"]),
      service: str(r.fields["service_name"]),
      kind: str(r.fields["request_type"]),
      status: str(r.fields["status"]),
      ruleId: key(r.fields["approvalrule_id"]),
      ruleName: str(r.fields["approvalrule_name"]),
    }));
  }

  /** Names of people and teams by id, for the rules' approvers. */
  private async names(cls: "Person" | "Team", ids: number[]): Promise<Map<number, string>> {
    if (!ids.length) return new Map();
    const rows = await this.rows(cls, `SELECT ${cls} WHERE id IN (${[...new Set(ids)].join(",")})`, "id,friendlyname");
    return new Map(rows.map((r) => [r.id, str(r.fields["friendlyname"])]));
  }

  async list(): Promise<ApprovalRuleDto[]> {
    const [rules, subcategories] = await Promise.all([
      this.rows("ApprovalRule", "SELECT ApprovalRule", RULE_FIELDS),
      this.subcategories(),
    ]);
    const personIds: number[] = [];
    const teamIds: number[] = [];
    for (const rule of rules) {
      for (const n of LEVELS) {
        const approvers = parseApprovers(str(rule.fields[`level${n}_rule`]));
        personIds.push(...approvers.personIds, ...parseStandIns(str(rule.fields[`level${n}_substitute_query`])).personIds);
        teamIds.push(...approvers.memberTeamIds, ...approvers.leadTeamIds);
      }
    }
    const [people, teams] = await Promise.all([this.names("Person", personIds), this.names("Team", teamIds)]);
    return rules
      .map((rule) => toDto(rule, subcategories, people, teams))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(id: number): Promise<ApprovalRuleDto> {
    const rule = (await this.list()).find((r) => r.id === id);
    if (!rule) throw notFound(`No approval rule ${id}.`);
    return rule;
  }

  async options(): Promise<ApprovalRuleOptions> {
    const [subcategories, windows, teams, roles] = await Promise.all([
      this.subcategories(),
      // The working hours: Combodo's coverage windows (the Business hours screen).
      this.client
        .call("core/get", { class: "CoverageWindow", key: "SELECT CoverageWindow", output_fields: "id,name" })
        .then((r) => normalizeObjects(r.objects))
        .catch(() => [] as FlatObject[]),
      this.rows("Team", "SELECT Team WHERE status = 'active'", "id,name,org_name"),
      this.rows(TEAM_ROLE_CLASS, `SELECT ${TEAM_ROLE_CLASS} WHERE name = '${oqlString(TEAM_LEADER_ROLE)}'`, "id"),
    ]);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    return {
      requestTypes: subcategories
        // An obsolete request type is offered only while a rule still names it.
        .filter((s) => s.status !== "obsolete" || s.ruleId)
        .map((s) => ({
          id: s.id,
          name: s.name,
          service: s.service,
          kind: s.kind,
          rule: s.ruleId ? { id: s.ruleId, name: s.ruleName } : null,
        }))
        .sort((a, b) => a.service.localeCompare(b.service) || a.name.localeCompare(b.name)),
      workingHours: windows.map((w) => ({ id: w.id, name: str(w.fields["name"]) })).sort(byName),
      teams: teams
        .map((t) => ({ id: t.id, name: str(t.fields["name"]), organization: str(t.fields["org_name"]) }))
        .sort(byName),
      teamLeadRole: roles.length > 0,
      mailConfigured: this.mailConfigured,
    };
  }

  async create(input: ApprovalRuleInput): Promise<ApprovalRuleDto> {
    await this.validate(input, undefined);
    const fields = ruleFields(input, new Map());
    const created = await this.write("core/create", { class: "ApprovalRule", fields, output_fields: "id" });
    const id = normalizeObjects(created.objects)[0]?.id;
    if (!id) throw new AppError("upstream_error", "iTop did not return the new approval rule.");
    await this.setRequestTypes(id, input.requestTypeIds, await this.subcategories());
    return this.get(id);
  }

  async update(id: number, input: ApprovalRuleInput): Promise<ApprovalRuleDto> {
    const existing = await this.one(id);
    await this.validate(input, id);
    const fields = ruleFields(input, keptParts(existing));
    await this.write("core/update", { class: "ApprovalRule", key: id, fields, output_fields: "id" });
    await this.setRequestTypes(id, input.requestTypeIds, await this.subcategories());
    return this.get(id);
  }

  /** Takes the rule off its request types, then deletes it. Approvals already running carry on. */
  async remove(id: number): Promise<void> {
    await this.one(id);
    await this.setRequestTypes(id, [], await this.subcategories());
    await this.write("core/delete", { class: "ApprovalRule", key: id });
  }

  private async one(id: number): Promise<FlatObject> {
    const [rule] = await this.rows("ApprovalRule", `SELECT ApprovalRule WHERE id = ${id}`, RULE_FIELDS);
    if (!rule) throw notFound(`No approval rule ${id}.`);
    return rule;
  }

  /**
   * Sets the rule on exactly these request types: added ones (taken from any
   * other rule, since a request type has one rule) and cleared on the rest.
   */
  private async setRequestTypes(ruleId: number, wanted: number[], all: Subcategory[]): Promise<void> {
    const want = new Set(wanted);
    const changes = [
      ...all.filter((s) => want.has(s.id) && s.ruleId !== ruleId).map((s) => ({ id: s.id, rule: ruleId })),
      ...all.filter((s) => !want.has(s.id) && s.ruleId === ruleId).map((s) => ({ id: s.id, rule: 0 })),
    ];
    for (const change of changes) {
      await this.write("core/update", {
        class: "ServiceSubcategory",
        key: change.id,
        fields: { approvalrule_id: change.rule },
        output_fields: "id",
      });
    }
  }

  /** Everything a rule names must exist; checked before anything is written. */
  private async validate(input: ApprovalRuleInput, id: number | undefined): Promise<void> {
    const name = input.name.trim();
    if (!name) throw badRequest("Give the rule a name.");
    if (!input.levels.length || input.levels.length > 2) throw badRequest("A rule has one or two levels.");
    input.levels.forEach((level, i) => checkLevel(level, i + 1, id === undefined));

    const personIds = input.levels.flatMap((l) => [
      ...l.approvers.flatMap((a) => (a.kind === "people" ? a.ids : [])),
      ...(l.standIn?.who ?? []).flatMap((s) => (s.kind === "people" ? s.ids : [])),
    ]);
    const teamIds = input.levels.flatMap((l) =>
      l.approvers.flatMap((a) => (a.kind === "team_members" || a.kind === "team_leads" ? a.teamIds : [])),
    );
    const [sameName, window, people, teams, subcategories] = await Promise.all([
      this.rows("ApprovalRule", `SELECT ApprovalRule WHERE name = '${oqlString(name)}'`, "id"),
      this.rows("CoverageWindow", `SELECT CoverageWindow WHERE id = ${input.workingHoursId}`, "id"),
      this.existing("Person", personIds),
      this.existing("Team", teamIds),
      this.existing("ServiceSubcategory", input.requestTypeIds),
    ]);
    if (sameName.some((r) => r.id !== id)) throw badRequest(`There is already an approval rule called “${name}”.`);
    if (!window.length) throw badRequest("Choose the working hours the time limits count in.");
    if (people.size < new Set(personIds).size) throw badRequest("Someone chosen as an approver or stand-in no longer exists.");
    if (teams.size < new Set(teamIds).size) throw badRequest("A team chosen here no longer exists.");
    if (subcategories.size < new Set(input.requestTypeIds).size) throw badRequest("A request type chosen here no longer exists.");
  }

  private async existing(cls: string, ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    const rows = await this.rows(cls, `SELECT ${cls} WHERE id IN (${[...new Set(ids)].join(",")})`, "id");
    return new Set(rows.map((r) => r.id));
  }
}

function checkLevel(level: RuleLevelInput, n: number, isNew: boolean): void {
  const chosen = level.approvers.filter((a) =>
    a.kind === "people" ? a.ids.length > 0 : a.kind === "team_members" || a.kind === "team_leads" ? a.teamIds.length > 0 : true,
  );
  if (!chosen.length) throw badRequest(`Level ${n}: choose who approves.`);
  const standIns = (level.standIn?.who ?? []).filter((s) => s.kind !== "people" || s.ids.length > 0);
  if (level.standIn && standIns.length) {
    if (!level.timeLimitHours) throw badRequest(`Level ${n}: a stand-in is asked after part of the time limit, so set one.`);
  }
  if (isNew) {
    const kept = [...level.approvers, ...(level.standIn?.who ?? [])].some((a) => a.kind === "kept");
    if (kept) throw badRequest("A new rule cannot reuse parts of another rule.");
  }
}

/** The ApprovalRule fields for an input; `kept` resolves the parts kept from the rule as it was. */
function ruleFields(input: ApprovalRuleInput, kept: KeptParts): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    name: input.name.trim(),
    description: input.description?.trim() ?? "",
    coveragewindow_id: input.workingHoursId,
  };
  for (const n of LEVELS) {
    const level = input.levels[n - 1];
    const prefix = `level${n}_`;
    if (!level) {
      // No second level: the extension skips a level whose query is empty.
      Object.assign(fields, {
        [`${prefix}rule`]: "",
        [`${prefix}default_approval`]: "no",
        [`${prefix}timeout`]: 0,
        [`${prefix}exit_condition`]: "first_reply",
        [`${prefix}substitute_query`]: "",
        [`${prefix}substitute_timeout`]: 0,
      });
      continue;
    }
    const approvers = level.approvers.filter((a) =>
      a.kind === "people" ? a.ids.length > 0 : a.kind === "team_members" || a.kind === "team_leads" ? a.teamIds.length > 0 : true,
    );
    const standIns = (level.standIn?.who ?? []).filter((s) => s.kind !== "people" || s.ids.length > 0);
    const hours = level.timeLimitHours;
    const standIn = standIns.length && hours > 0 ? buildStandIns(standIns, (ref) => kept.get(`s${ref}`)) : "";
    Object.assign(fields, {
      [`${prefix}rule`]: buildApprovers(approvers, (ref) => kept.get(ref)),
      [`${prefix}default_approval`]: hours > 0 && level.onTimeout === "approve" ? "yes" : "no",
      [`${prefix}timeout`]: hours,
      [`${prefix}exit_condition`]: decisionToItop(level.decision),
      [`${prefix}substitute_query`]: standIn,
      [`${prefix}substitute_timeout`]: standIn ? (level.standIn?.afterPercent ?? 50) : 0,
    });
  }
  return fields;
}

/**
 * The parts of a rule's queries this screen cannot show, by the refs the
 * DTO gives them. Stand-in refs are given without their "s" (`s1:0` is
 * written `1:0` in a stand-in's ref) and looked up with it.
 */
function keptParts(rule: FlatObject): KeptParts {
  const kept: KeptParts = new Map();
  for (const n of LEVELS) {
    parseApprovers(str(rule.fields[`level${n}_rule`])).kept.forEach((part, i) => kept.set(`${n}:${i}`, part));
    parseStandIns(str(rule.fields[`level${n}_substitute_query`])).kept.forEach((part, i) => kept.set(`s${n}:${i}`, part));
  }
  return kept;
}

const named = (ids: number[], names: Map<number, string>): Named[] =>
  ids.map((id) => ({ id, name: names.get(id) ?? `#${id}` }));

function toLevel(rule: FlatObject, n: number, people: Map<number, string>, teams: Map<number, string>): RuleLevel {
  const f = (name: string) => str(rule.fields[`level${n}_${name}`]);
  const parsed = parseApprovers(f("rule"));
  const approvers: Approver[] = [
    ...(parsed.manager ? [{ kind: "manager" as const }] : []),
    ...(parsed.memberTeamIds.length ? [{ kind: "team_members" as const, teams: named(parsed.memberTeamIds, teams) }] : []),
    ...(parsed.leadTeamIds.length ? [{ kind: "team_leads" as const, teams: named(parsed.leadTeamIds, teams) }] : []),
    ...(parsed.personIds.length ? [{ kind: "people" as const, people: named(parsed.personIds, people) }] : []),
    ...parsed.kept.map((_, i) => ({ kind: "kept" as const, ref: `${n}:${i}` })),
  ];
  const timeLimitHours = Math.max(0, Number(f("timeout")) || 0);
  const subs = parseStandIns(f("substitute_query"));
  const who: StandIn[] = [
    ...(subs.approverManager ? [{ kind: "approver_manager" as const }] : []),
    ...(subs.personIds.length ? [{ kind: "people" as const, people: named(subs.personIds, people) }] : []),
    ...subs.kept.map((_, i) => ({ kind: "kept" as const, ref: `${n}:${i}` })),
  ];
  return {
    approvers,
    decision: decisionFromItop(f("exit_condition")),
    timeLimitHours,
    onTimeout: f("default_approval") === "yes" ? "approve" : "reject",
    standIn: who.length ? { who, afterPercent: Math.min(100, Math.max(0, Number(f("substitute_timeout")) || 0)) } : null,
  };
}

function toDto(
  rule: FlatObject,
  subcategories: Subcategory[],
  people: Map<number, string>,
  teams: Map<number, string>,
): ApprovalRuleDto {
  const windowId = key(rule.fields["coveragewindow_id"]);
  // Level 2 exists when it names approvers; level 1 always shows, even empty.
  const levels = LEVELS.filter((n) => n === 1 || str(rule.fields[`level${n}_rule`]).trim() !== "").map((n) =>
    toLevel(rule, n, people, teams),
  );
  return {
    id: rule.id,
    name: str(rule.fields["name"]),
    description: str(rule.fields["description"]),
    workingHours: windowId ? { id: windowId, name: str(rule.fields["coveragewindow_name"]) } : null,
    requestTypes: subcategories
      .filter((s) => s.ruleId === rule.id)
      .map(({ id, name, service }) => ({ id, name, service }))
      .sort((a, b) => a.service.localeCompare(b.service) || a.name.localeCompare(b.name)),
    levels,
  };
}
