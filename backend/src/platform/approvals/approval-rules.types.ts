/**
 * Approval rules DTOs. Mirrored by frontend/src/features/approval-rules/types.ts.
 *
 * An approval rule says who must approve a request of the request types
 * (service subcategories) it is set on: one or two levels, each with its
 * approvers, how the level is decided, a time limit and a stand-in. None of
 * iTop's terms (OQL, exit conditions, percentages of a timeout) reach the
 * frontend: the screen deals in people, managers and teams.
 */

/**
 * How a level is decided, in the extension's own three ways:
 *   first_answer  the first answer decides, approve or reject (first_reply);
 *   all_approve   everyone must approve; one rejection rejects (first_reject);
 *   any_approve   one approval is enough; rejected only if everyone rejects (first_approve).
 */
export type Decision = "first_answer" | "all_approve" | "any_approve";
export const DECISIONS: readonly Decision[] = ["first_answer", "all_approve", "any_approve"];

export interface Named {
  id: number;
  name: string;
}

/** Who approves a level. Several are combined: anyone they name is an approver. */
export type Approver =
  | { kind: "people"; people: Named[] }
  /** The manager of the person the request is for (their Person's manager). */
  | { kind: "manager" }
  /** Every active member of these teams. */
  | { kind: "team_members"; teams: Named[] }
  /** The active members of these teams whose role in the team is "Team leader". */
  | { kind: "team_leads"; teams: Named[] }
  /** Set up outside this screen in a form it cannot show; kept as it is. */
  | { kind: "kept"; ref: string };

export type ApproverInput =
  | { kind: "people"; ids: number[] }
  | { kind: "manager" }
  | { kind: "team_members"; teamIds: number[] }
  | { kind: "team_leads"; teamIds: number[] }
  | { kind: "kept"; ref: string };

/** Who is asked in an approver's place once part of the time limit has passed. */
export type StandIn =
  | { kind: "people"; people: Named[] }
  /** The manager of the approver who has not answered. */
  | { kind: "approver_manager" }
  | { kind: "kept"; ref: string };

export type StandInInput =
  | { kind: "people"; ids: number[] }
  | { kind: "approver_manager" }
  | { kind: "kept"; ref: string };

export interface RuleLevel {
  approvers: Approver[];
  decision: Decision;
  /** Working hours (of the rule's working hours) to wait for answers; 0: no limit. */
  timeLimitHours: number;
  /** What happens when the time limit passes with the level undecided. */
  onTimeout: "approve" | "reject";
  /** Asked after `afterPercent` % of the time limit, for approvers who have not answered. */
  standIn: { who: StandIn[]; afterPercent: number } | null;
}

export interface RuleLevelInput {
  approvers: ApproverInput[];
  decision: Decision;
  timeLimitHours: number;
  onTimeout: "approve" | "reject";
  standIn?: { who: StandInInput[]; afterPercent: number } | null;
}

/** A request type: a service subcategory, named with its service. */
export interface RequestType {
  id: number;
  name: string;
  service: string;
}

export interface ApprovalRuleDto {
  id: number;
  name: string;
  description: string;
  /** The working hours the time limits count in. */
  workingHours: Named | null;
  /** The request types that need this rule's approval. */
  requestTypes: RequestType[];
  /** One or two. */
  levels: RuleLevel[];
}

export interface ApprovalRuleInput {
  name: string;
  description?: string;
  workingHoursId: number;
  requestTypeIds: number[];
  levels: RuleLevelInput[];
}

/** What the editor offers. */
export interface ApprovalRuleOptions {
  /** Every request type in use, with the rule it has now (one rule each). */
  requestTypes: Array<RequestType & { kind: string; rule: Named | null }>;
  workingHours: Named[];
  teams: Array<Named & { organization: string }>;
  /** False when no team role is called "Team leader" yet: "team leads" would find nobody. */
  teamLeadRole: boolean;
  /** False until notification emails are set up: approvers then see requests only on their Approvals page. */
  mailConfigured: boolean;
}
