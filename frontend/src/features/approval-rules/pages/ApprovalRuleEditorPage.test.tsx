import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, screen } from '@/test/render';
import { ApprovalRuleEditorPage } from './ApprovalRuleEditorPage';
import type { ApprovalRule, ApprovalRuleOptions } from '../types';

const save = vi.fn();
const OPTIONS: ApprovalRuleOptions = {
    requestTypes: [
      { id: 11, name: 'New laptop', service: 'Hardware', kind: 'service_request', rule: null },
      { id: 12, name: 'New phone', service: 'Hardware', kind: 'service_request', rule: { id: 99, name: 'Phones' } },
    ],
    workingHours: [{ id: 2, name: 'Office hours' }],
    teams: [{ id: 7, name: 'IT Ops', organization: 'Demo' }],
    teamLeadRole: false,
    mailConfigured: false,
};
const state: { rule: ApprovalRule | undefined; options: ApprovalRuleOptions } = { rule: undefined, options: OPTIONS };

vi.mock('../api/approval-rules.api', () => ({
  useApprovalRule: () => ({ data: state.rule, isLoading: false, isError: false, error: null }),
  useApprovalRuleOptions: () => ({ data: state.options, isLoading: false, isError: false, error: null }),
  useSaveApprovalRule: () => ({ mutate: save, isPending: false, error: null }),
  useDeleteApprovalRule: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

// The people picker searches the BFF; these tests choose managers and teams.
vi.mock('@/features/users', () => ({ RecordPicker: () => null }));

beforeEach(() => {
  save.mockReset();
  state.rule = undefined;
  state.options = OPTIONS;
});

const open = (id = 'new') =>
  renderWithProviders(
    <Routes>
      <Route path="/approval-rules/:id" element={<ApprovalRuleEditorPage />} />
    </Routes>,
    { route: `/approval-rules/${id}` },
  );

describe('approval rule editor', () => {
  it('creates a two-level rule from plain choices', async () => {
    const user = userEvent.setup();
    open();

    await user.type(screen.getByLabelText('Name'), 'Hardware purchases');
    await user.click(screen.getByRole('checkbox', { name: 'New laptop' }));

    // Level 1: the requester's manager (ticked by default), 24 working hours, then rejected.
    await user.click(screen.getByRole('checkbox', { name: 'Set a time limit' }));
    await user.clear(screen.getByLabelText('If nobody decides within'));
    await user.type(screen.getByLabelText('If nobody decides within'), '24');
    await user.click(screen.getByRole('checkbox', { name: 'Ask a stand-in when an approver has not answered in time' }));
    expect(screen.getByText(/about 12 working hours/)).toBeInTheDocument();

    // Level 2: IT Ops's team leads, everyone must approve.
    await user.click(screen.getByRole('button', { name: 'Add a second level' }));
    const leads = screen.getAllByRole('checkbox', { name: 'A team’s team leads' })[1]!;
    const manager = screen.getAllByRole('checkbox', { name: 'The requester’s manager' })[1]!;
    await user.click(manager);
    await user.click(leads);
    await user.selectOptions(screen.getByLabelText('Level 2: teams whose team leads approve'), '7');
    await user.click(screen.getAllByRole('radio', { name: /Everyone must approve/ })[1]!);

    await user.click(screen.getByRole('button', { name: 'Create rule' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toEqual({
      name: 'Hardware purchases',
      description: '',
      // The only working hours there are, chosen for you.
      workingHoursId: 2,
      requestTypeIds: [11],
      levels: [
        {
          approvers: [{ kind: 'manager' }],
          decision: 'first_answer',
          timeLimitHours: 24,
          onTimeout: 'reject',
          standIn: { who: [{ kind: 'approver_manager' }], afterPercent: 50 },
        },
        {
          approvers: [{ kind: 'team_leads', teamIds: [7] }],
          decision: 'all_approve',
          timeLimitHours: 0,
          onTimeout: 'reject',
          standIn: null,
        },
      ],
    });
  }, 30_000);

  it('asks for the teams before saving when a team choice has none', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText('Name'), 'Team approval');
    await user.click(screen.getByRole('checkbox', { name: 'Members of a team' }));
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Level 1: choose the teams whose members approve.');
    expect(save).not.toHaveBeenCalled();
  }, 30_000);

  it('says that rules apply to new requests, that mail is not set up, and that nobody is a team leader yet', async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByText(/Changes apply to requests raised after you save/)).toBeInTheDocument();
    expect(screen.getByText(/Email is not set up yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'A team’s team leads' }));
    expect(screen.getByText(/Nobody has that role yet/)).toBeInTheDocument();
  }, 30_000);

  it('warns that saving moves a request type from the rule it has', async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByText('(now: Phones)')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /New phone/ }));
    expect(screen.getByText(/Saving moves “New phone” from its current rule to this one/)).toBeInTheDocument();
  }, 30_000);

  it('keeps approvers set up outside the screen, and drops them when asked', async () => {
    const user = userEvent.setup();
    state.rule = {
      id: 5,
      name: 'From iTop',
      description: '',
      workingHours: { id: 2, name: 'Office hours' },
      requestTypes: [{ id: 11, name: 'New laptop', service: 'Hardware' }],
      levels: [
        {
          approvers: [{ kind: 'kept', ref: '1:0' }, { kind: 'manager' }],
          decision: 'first_answer',
          timeLimitHours: 0,
          onTimeout: 'reject',
          standIn: null,
        },
      ],
    };
    state.options = { ...state.options, mailConfigured: true };
    open('5');
    expect(screen.queryByText(/Email is not set up yet/)).not.toBeInTheDocument();
    expect(screen.getByText(/an approver list set up outside this screen/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(save.mock.calls[0]?.[0].levels[0].approvers).toEqual([{ kind: 'manager' }, { kind: 'kept', ref: '1:0' }]);

    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(save.mock.calls[1]?.[0].levels[0].approvers).toEqual([{ kind: 'manager' }]);
    expect(save.mock.calls[1]?.[0].requestTypeIds).toEqual([11]);
  }, 30_000);
});
