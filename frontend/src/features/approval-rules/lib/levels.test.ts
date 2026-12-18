import { describe, expect, it } from 'vitest';
import { NEW_LEVEL, toLevelInput, toState } from './levels';
import type { RuleLevel } from '../types';

const LEVEL: RuleLevel = {
  approvers: [
    { kind: 'manager' },
    { kind: 'team_members', teams: [{ id: 4, name: 'IT Ops' }] },
    { kind: 'team_leads', teams: [{ id: 9, name: 'Finance' }] },
    { kind: 'people', people: [{ id: 3, name: 'Ann Approver' }] },
    { kind: 'kept', ref: '1:0' },
  ],
  decision: 'all_approve',
  timeLimitHours: 16,
  onTimeout: 'approve',
  standIn: { who: [{ kind: 'approver_manager' }, { kind: 'people', people: [{ id: 5, name: 'Ben' }] }], afterPercent: 25 },
};

describe('approval levels in the editor', () => {
  it('reads a level and sends it back unchanged', () => {
    expect(toLevelInput(toState(LEVEL), 1)).toEqual({
      approvers: [
        { kind: 'manager' },
        { kind: 'team_members', teamIds: [4] },
        { kind: 'team_leads', teamIds: [9] },
        { kind: 'people', ids: [3] },
        { kind: 'kept', ref: '1:0' },
      ],
      decision: 'all_approve',
      timeLimitHours: 16,
      onTimeout: 'approve',
      standIn: { who: [{ kind: 'approver_manager' }, { kind: 'people', ids: [5] }], afterPercent: 25 },
    });
  });

  it('starts a new level with the requester’s manager, no time limit and no stand-in', () => {
    expect(toLevelInput(NEW_LEVEL, 1)).toEqual({
      approvers: [{ kind: 'manager' }],
      decision: 'first_answer',
      timeLimitHours: 0,
      onTimeout: 'reject',
      standIn: null,
    });
  });

  it('offers the approver’s manager as stand-in on a level that has none yet', () => {
    const state = toState({ ...LEVEL, standIn: null });
    expect(state.standInOn).toBe(false);
    expect(state.standInManager).toBe(true);
  });

  it('sends no stand-in without a time limit, since it is asked after part of it', () => {
    const state = { ...toState(LEVEL), limited: false };
    expect(toLevelInput(state, 1)).toMatchObject({ timeLimitHours: 0, standIn: null });
  });

  it('says what is missing instead of sending a level that cannot work', () => {
    expect(toLevelInput({ ...NEW_LEVEL, manager: false }, 2)).toBe('Level 2: choose who approves.');
    expect(toLevelInput({ ...NEW_LEVEL, membersOn: true }, 1)).toBe('Level 1: choose the teams whose members approve.');
    expect(toLevelInput({ ...NEW_LEVEL, leadsOn: true }, 1)).toBe('Level 1: choose the teams whose team leads approve.');
    expect(toLevelInput({ ...NEW_LEVEL, limited: true, hours: 0 }, 1)).toMatch(/whole number of hours/);
    expect(toLevelInput({ ...NEW_LEVEL, limited: true, hours: 2.5 }, 1)).toMatch(/whole number of hours/);
    expect(toLevelInput({ ...NEW_LEVEL, limited: true, standInOn: true, standInManager: false }, 1)).toBe(
      'Level 1: choose the stand-in.',
    );
    expect(toLevelInput({ ...NEW_LEVEL, limited: true, standInOn: true, afterPercent: 100 }, 1)).toMatch(/1 to 99%/);
  });
});
