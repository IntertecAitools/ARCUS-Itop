import type { Option } from '@/features/users';
import type { Decision, Named, RuleLevel, RuleLevelInput, ApproverInput, StandInInput } from '../types';

/**
 * One approval level as the editor holds it, and its conversions to and from
 * what the BFF sends and takes. Pure, so tested without rendering.
 */

export interface LevelState {
  manager: boolean;
  membersOn: boolean;
  memberTeams: Named[];
  leadsOn: boolean;
  leadTeams: Named[];
  people: Option[];
  /** Refs of parts set up outside this screen that are still kept. */
  kept: string[];
  decision: Decision;
  limited: boolean;
  hours: number;
  onTimeout: 'approve' | 'reject';
  standInOn: boolean;
  standInManager: boolean;
  standInPeople: Option[];
  standInKept: string[];
  afterPercent: number;
}

export const NEW_LEVEL: LevelState = {
  manager: true,
  membersOn: false,
  memberTeams: [],
  leadsOn: false,
  leadTeams: [],
  people: [],
  kept: [],
  decision: 'first_answer',
  limited: false,
  hours: 24,
  onTimeout: 'reject',
  standInOn: false,
  standInManager: true,
  standInPeople: [],
  standInKept: [],
  afterPercent: 50,
};

const asOptions = (list: Named[]): Option[] => list.map((p) => ({ id: p.id, label: p.name }));

export function toState(level: RuleLevel): LevelState {
  const teamsOf = (kind: 'team_members' | 'team_leads') =>
    level.approvers.flatMap((a) => (a.kind === kind ? a.teams : []));
  const memberTeams = teamsOf('team_members');
  const leadTeams = teamsOf('team_leads');
  const who = level.standIn?.who ?? [];
  return {
    manager: level.approvers.some((a) => a.kind === 'manager'),
    membersOn: memberTeams.length > 0,
    memberTeams,
    leadsOn: leadTeams.length > 0,
    leadTeams,
    people: asOptions(level.approvers.flatMap((a) => (a.kind === 'people' ? a.people : []))),
    kept: level.approvers.flatMap((a) => (a.kind === 'kept' ? [a.ref] : [])),
    decision: level.decision,
    limited: level.timeLimitHours > 0,
    hours: level.timeLimitHours || 24,
    onTimeout: level.onTimeout,
    standInOn: who.length > 0,
    // A level without a stand-in offers the approver's manager first, as a new level does.
    standInManager: who.length ? who.some((s) => s.kind === 'approver_manager') : true,
    standInPeople: asOptions(who.flatMap((s) => (s.kind === 'people' ? s.people : []))),
    standInKept: who.flatMap((s) => (s.kind === 'kept' ? [s.ref] : [])),
    afterPercent: level.standIn?.afterPercent ?? 50,
  };
}

/** The level as the BFF takes it, or the reason it cannot be saved yet. */
export function toLevelInput(s: LevelState, n: number): RuleLevelInput | string {
  const approvers: ApproverInput[] = [
    ...(s.manager ? [{ kind: 'manager' as const }] : []),
    ...(s.membersOn && s.memberTeams.length ? [{ kind: 'team_members' as const, teamIds: s.memberTeams.map((t) => t.id) }] : []),
    ...(s.leadsOn && s.leadTeams.length ? [{ kind: 'team_leads' as const, teamIds: s.leadTeams.map((t) => t.id) }] : []),
    ...(s.people.length ? [{ kind: 'people' as const, ids: s.people.map((p) => p.id) }] : []),
    ...s.kept.map((ref) => ({ kind: 'kept' as const, ref })),
  ];
  if (s.membersOn && !s.memberTeams.length) return `Level ${n}: choose the teams whose members approve.`;
  if (s.leadsOn && !s.leadTeams.length) return `Level ${n}: choose the teams whose team leads approve.`;
  if (!approvers.length) return `Level ${n}: choose who approves.`;
  if (s.limited && !(Number.isInteger(s.hours) && s.hours >= 1)) return `Level ${n}: the time limit is a whole number of hours, at least 1.`;
  let standIn: RuleLevelInput['standIn'] = null;
  if (s.limited && s.standInOn) {
    const who: StandInInput[] = [
      ...(s.standInManager ? [{ kind: 'approver_manager' as const }] : []),
      ...(s.standInPeople.length ? [{ kind: 'people' as const, ids: s.standInPeople.map((p) => p.id) }] : []),
      ...s.standInKept.map((ref) => ({ kind: 'kept' as const, ref })),
    ];
    if (!who.length) return `Level ${n}: choose the stand-in.`;
    if (!(Number.isInteger(s.afterPercent) && s.afterPercent >= 1 && s.afterPercent <= 99)) {
      return `Level ${n}: ask the stand-in after 1 to 99% of the time limit.`;
    }
    standIn = { who, afterPercent: s.afterPercent };
  }
  return {
    approvers,
    decision: s.decision,
    timeLimitHours: s.limited ? s.hours : 0,
    onTimeout: s.onTimeout,
    standIn,
  };
}
