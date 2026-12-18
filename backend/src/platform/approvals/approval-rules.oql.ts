import { badRequest } from "../../core/errors.js";
import { splitTopLevelOr } from "../admin/notifications.service.js";
import type { ApproverInput, Decision, StandInInput } from "./approval-rules.types.js";

/**
 * Approvers <-> the OQL queries iTop's approval extension runs.
 *
 * A level's approvers are `level<N>_rule`, a query for Persons run against
 * the request (`:this->…`). Its stand-ins are `level<N>_substitute_query`,
 * run for each approver who has not answered (`:approver->…`). Nobody writes
 * these here: the screen's choices become one `SELECT Person WHERE … OR …`,
 * and that query reads back into the same choices. A part this file did not
 * write (someone typed it in iTop) is kept as it is, by position, so saving
 * the rule here never loses it.
 */

/** The team role that makes a member a team lead (a ContactType, by name). Shared with notifications. */
export const TEAM_LEAD_ROLE = "Team leader";

const PREFIX = "SELECT Person WHERE ";

/** The manager of the person the request is for. */
const MANAGER = "id IN (SELECT Person AS m JOIN Person AS e ON e.manager_id = m.id WHERE e.id = :this->caller_id)";

const teamMembers = (ids: string) =>
  `id IN (SELECT Person AS p JOIN lnkPersonToTeam AS l ON l.person_id = p.id WHERE l.team_id IN (${ids}) ` +
  `AND p.status = 'active')`;

const teamLeads = (ids: string) =>
  `id IN (SELECT Person AS p JOIN lnkPersonToTeam AS l ON l.person_id = p.id WHERE l.team_id IN (${ids}) ` +
  `AND l.role_name = '${TEAM_LEAD_ROLE}' AND p.status = 'active')`;

/** The manager of the approver who has not answered. */
const APPROVER_MANAGER = "id = :approver->manager_id";

/** Compared without spaces or case, so `id=:x` and `id = :x` are one thing. */
const compact = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A pattern for a condition built from a list of ids, capturing the list. */
const idsPattern = (make: (ids: string) => string) =>
  new RegExp(`^${escapeRe(compact(make("\u0000"))).replace("\u0000", "([\\d,]+)")}$`);

const TEAM_MEMBERS_RE = idsPattern(teamMembers);
const TEAM_LEADS_RE = idsPattern(teamLeads);
const ONE_ID_RE = /^id=(\d+)$/;
const IDS_RE = /^idin\(([\d,]+)\)$/;

/** The extension's own samples, written as whole queries: read as the same choices. */
const SAMPLE_MANAGER = compact(
  "SELECT Person AS manager JOIN Person AS employee ON employee.manager_id = manager.id WHERE employee.id = :this->caller_id",
);

const ids = (list: string) =>
  list
    .split(",")
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0);
const unique = (list: number[]) => [...new Set(list)];
const unwrap = (s: string) => (s.startsWith("(") && s.endsWith(")") ? s.slice(1, -1).trim() : s);
const normalise = (s: string) => s.replace(/\s+/g, " ").trim();

export interface ParsedApprovers {
  personIds: number[];
  manager: boolean;
  memberTeamIds: number[];
  leadTeamIds: number[];
  /** Parts this screen cannot show, or a whole query of another shape. */
  kept: string[];
}

export interface ParsedStandIns {
  personIds: number[];
  approverManager: boolean;
  kept: string[];
}

/** The parts of `SELECT Person WHERE a OR b …`, or null for a query of another shape. */
function personConditions(oql: string): string[] | null {
  const text = normalise(oql);
  if (!text.toUpperCase().startsWith(PREFIX.toUpperCase())) return null;
  return splitTopLevelOr(text.slice(PREFIX.length)).map((part) => normalise(unwrap(part)));
}

/** People named by id (`id = 3`, `id IN (3, 5)`), or null. */
function peopleIn(part: string): number[] | null {
  const c = compact(part);
  const one = ONE_ID_RE.exec(c);
  if (one) return [Number(one[1])];
  const many = IDS_RE.exec(c);
  return many ? ids(many[1]!) : null;
}

export function parseApprovers(oql: string): ParsedApprovers {
  const parsed: ParsedApprovers = { personIds: [], manager: false, memberTeamIds: [], leadTeamIds: [], kept: [] };
  const text = normalise(oql);
  if (!text) return parsed;
  if (compact(text) === SAMPLE_MANAGER) {
    parsed.manager = true;
    return parsed;
  }
  const parts = personConditions(text);
  if (!parts) {
    parsed.kept.push(text);
    return parsed;
  }
  for (const part of parts) {
    const c = compact(part);
    const people = peopleIn(part);
    const members = TEAM_MEMBERS_RE.exec(c);
    const leads = TEAM_LEADS_RE.exec(c);
    if (people) parsed.personIds.push(...people);
    else if (c === compact(MANAGER)) parsed.manager = true;
    else if (members) parsed.memberTeamIds.push(...ids(members[1]!));
    else if (leads) parsed.leadTeamIds.push(...ids(leads[1]!));
    else parsed.kept.push(part);
  }
  parsed.personIds = unique(parsed.personIds);
  parsed.memberTeamIds = unique(parsed.memberTeamIds);
  parsed.leadTeamIds = unique(parsed.leadTeamIds);
  return parsed;
}

export function parseStandIns(oql: string): ParsedStandIns {
  const parsed: ParsedStandIns = { personIds: [], approverManager: false, kept: [] };
  const text = normalise(oql);
  if (!text) return parsed;
  const parts = personConditions(text);
  if (!parts) {
    parsed.kept.push(text);
    return parsed;
  }
  for (const part of parts) {
    const people = peopleIn(part);
    if (people) parsed.personIds.push(...people);
    else if (compact(part) === compact(APPROVER_MANAGER)) parsed.approverManager = true;
    else parsed.kept.push(part);
  }
  parsed.personIds = unique(parsed.personIds);
  return parsed;
}

type Kept = (ref: string) => string | undefined;

/** Joins conditions into one query; a kept whole query stands alone. */
function join(conditions: string[], whole: string | null, total: number, what: string): string {
  if (whole !== null) {
    if (total > 1) {
      throw badRequest(
        `${what} were set up outside this screen in a form that cannot be combined with others. Remove it to choose here.`,
      );
    }
    return whole;
  }
  return conditions.length ? PREFIX + conditions.join(" OR ") : "";
}

const idList = (list: number[]) => unique(list).join(", ");

/** The query for a level's approvers. `kept` gives back a kept part by its ref. */
export function buildApprovers(input: ApproverInput[], kept: Kept): string {
  const conditions: string[] = [];
  const people: number[] = [];
  let whole: string | null = null;
  for (const a of input) {
    switch (a.kind) {
      case "people":
        people.push(...a.ids);
        break;
      case "manager":
        if (!conditions.includes(MANAGER)) conditions.push(MANAGER);
        break;
      case "team_members":
        if (a.teamIds.length) conditions.push(teamMembers(idList(a.teamIds)));
        break;
      case "team_leads":
        if (a.teamIds.length) conditions.push(teamLeads(idList(a.teamIds)));
        break;
      case "kept": {
        const part = keptPart(kept, a.ref);
        if (part.toUpperCase().startsWith("SELECT ")) whole = part;
        else conditions.push(`(${part})`);
        break;
      }
    }
  }
  if (people.length) conditions.push(`id IN (${idList(people)})`);
  return join(conditions, whole, input.length, "These approvers");
}

/** The query for a level's stand-ins. */
export function buildStandIns(input: StandInInput[], kept: Kept): string {
  const conditions: string[] = [];
  const people: number[] = [];
  let whole: string | null = null;
  for (const s of input) {
    if (s.kind === "people") people.push(...s.ids);
    else if (s.kind === "approver_manager") {
      if (!conditions.includes(APPROVER_MANAGER)) conditions.push(APPROVER_MANAGER);
    } else {
      const part = keptPart(kept, s.ref);
      if (part.toUpperCase().startsWith("SELECT ")) whole = part;
      else conditions.push(`(${part})`);
    }
  }
  if (people.length) conditions.push(`id IN (${idList(people)})`);
  return join(conditions, whole, input.length, "These stand-ins");
}

function keptPart(kept: Kept, ref: string): string {
  const part = kept(ref);
  if (part === undefined) throw badRequest("A part of this rule set up earlier no longer exists; reload and try again.");
  return part;
}

/* ------------------------------------------------------------------------ *
 * The level's other settings
 * ------------------------------------------------------------------------ */

const DECISION_TO_ITOP: Record<Decision, string> = {
  first_answer: "first_reply",
  all_approve: "first_reject",
  any_approve: "first_approve",
};

export const decisionToItop = (d: Decision): string => DECISION_TO_ITOP[d];

/** iTop's exit condition in our words; an unknown value reads as its default, first_reply. */
export function decisionFromItop(value: string): Decision {
  const found = (Object.entries(DECISION_TO_ITOP) as Array<[Decision, string]>).find(([, v]) => v === value);
  return found ? found[0] : "first_answer";
}
