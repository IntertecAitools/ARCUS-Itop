import type { Approver, Decision, RuleLevel } from '../types';

export const DECISION_LABEL: Record<Decision, string> = {
  first_answer: 'The first answer decides',
  all_approve: 'Everyone must approve',
  any_approve: 'One approval is enough',
};

export const DECISION_HINT: Record<Decision, string> = {
  first_answer: 'Whoever answers first approves or rejects for the whole level.',
  all_approve: 'Approved once every approver says yes; one “reject” rejects the request.',
  any_approve: 'Approved as soon as one approver says yes; rejected only if every approver says no.',
};

const names = (list: Array<{ name: string }>) => list.map((x) => x.name).join(', ');

export function describeApprover(a: Approver): string {
  switch (a.kind) {
    case 'manager':
      return 'the requester’s manager';
    case 'people':
      return names(a.people);
    case 'team_members':
      return `members of ${names(a.teams)}`;
    case 'team_leads':
      return `team leads of ${names(a.teams)}`;
    case 'kept':
      return 'people set up outside this screen';
  }
}

/** "the requester’s manager; then team leads of IT Ops" — who approves, level by level. */
export function describeLevels(levels: RuleLevel[]): string {
  return levels
    .map((level) => level.approvers.map(describeApprover).join(' or ') || 'nobody yet')
    .join('; then ');
}

/** Hours of the time limit a percentage stands for, rounded to a quarter hour. */
export function hoursOf(percent: number, timeLimitHours: number): number {
  return Math.round(((percent / 100) * timeLimitHours) * 4) / 4;
}
