import { describe, expect, it } from 'vitest';
import { describeLevels, hoursOf } from './describe';

describe('describing approval rules', () => {
  it('says who approves, level by level', () => {
    expect(
      describeLevels([
        { approvers: [{ kind: 'manager' }], decision: 'first_answer', timeLimitHours: 0, onTimeout: 'reject', standIn: null },
        {
          approvers: [
            { kind: 'team_leads', teams: [{ id: 1, name: 'IT Ops' }] },
            { kind: 'people', people: [{ id: 2, name: 'Ann' }, { id: 3, name: 'Ben' }] },
          ],
          decision: 'all_approve',
          timeLimitHours: 0,
          onTimeout: 'reject',
          standIn: null,
        },
      ]),
    ).toBe('the requester’s manager; then team leads of IT Ops or Ann, Ben');
  });

  it('turns a share of the time limit into hours', () => {
    expect(hoursOf(50, 24)).toBe(12);
    expect(hoursOf(80, 70)).toBe(56);
    expect(hoursOf(33, 10)).toBe(3.25);
  });
});
