// approval-rules: feature types. Mirrors the BFF's approval-rules.types.ts
// (/api/admin/approvals/rules).

/**
 * How a level is decided:
 *   first_answer  the first answer decides, approve or reject;
 *   all_approve   everyone must approve; one rejection rejects;
 *   any_approve   one approval is enough; rejected only if everyone rejects.
 */
export type Decision = 'first_answer' | 'all_approve' | 'any_approve';

export interface Named {
  id: number;
  name: string;
}

export type Approver =
  | { kind: 'people'; people: Named[] }
  /** The manager of the person the request is for. */
  | { kind: 'manager' }
  | { kind: 'team_members'; teams: Named[] }
  | { kind: 'team_leads'; teams: Named[] }
  /** Set up outside this screen; kept as it is. */
  | { kind: 'kept'; ref: string };

export type ApproverInput =
  | { kind: 'people'; ids: number[] }
  | { kind: 'manager' }
  | { kind: 'team_members'; teamIds: number[] }
  | { kind: 'team_leads'; teamIds: number[] }
  | { kind: 'kept'; ref: string };

export type StandIn =
  | { kind: 'people'; people: Named[] }
  /** The manager of the approver who has not answered. */
  | { kind: 'approver_manager' }
  | { kind: 'kept'; ref: string };

export type StandInInput =
  | { kind: 'people'; ids: number[] }
  | { kind: 'approver_manager' }
  | { kind: 'kept'; ref: string };

export interface RuleLevel {
  approvers: Approver[];
  decision: Decision;
  /** Working hours to wait for answers; 0: no limit. */
  timeLimitHours: number;
  onTimeout: 'approve' | 'reject';
  /** Asked after `afterPercent` % of the time limit. */
  standIn: { who: StandIn[]; afterPercent: number } | null;
}

export interface RuleLevelInput {
  approvers: ApproverInput[];
  decision: Decision;
  timeLimitHours: number;
  onTimeout: 'approve' | 'reject';
  standIn?: { who: StandInInput[]; afterPercent: number } | null;
}

export interface RequestType {
  id: number;
  name: string;
  service: string;
}

export interface ApprovalRule {
  id: number;
  name: string;
  description: string;
  workingHours: Named | null;
  requestTypes: RequestType[];
  levels: RuleLevel[];
}

export interface ApprovalRuleInput {
  name: string;
  description?: string;
  workingHoursId: number;
  requestTypeIds: number[];
  levels: RuleLevelInput[];
}

export interface ApprovalRuleOptions {
  requestTypes: Array<RequestType & { kind: string; rule: Named | null }>;
  workingHours: Named[];
  teams: Array<Named & { organization: string }>;
  teamLeadRole: boolean;
  mailConfigured: boolean;
}
