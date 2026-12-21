import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, screen, within } from '@/test/render';
import { NotificationEditorPage } from './NotificationEditorPage';

const save = vi.fn();
let mail = { sender: true, relay: true };

/** User Request has a lifecycle; a plain Ticket has no statuses. */
const makeOptions = (recordType: string) => ({
  recordTypes: [
    { name: 'Ticket', label: 'Ticket', ticket: true },
    { name: 'UserRequest', label: 'User Request', ticket: true },
  ],
  states: recordType === 'UserRequest' ? [{ code: 'resolved', label: 'Resolved' }] : [],
  fields: [],
  slaTimers: [],
  slaPercents: [],
  // A User Request has a caller, an agent and a team; a plain Ticket here only the first two.
  roles:
    recordType === 'UserRequest'
      ? ['caller', 'agent', 'team', 'agent_manager', 'caller_manager', 'team_leads']
      : ['caller', 'agent'],
  tokens: [],
});
// One object per record type, as react-query returns the same data on every
// render: a fresh object each time re-runs the page's effects forever.
const OPTIONS = { Ticket: makeOptions('Ticket'), UserRequest: makeOptions('UserRequest') };
const optionsFor = (recordType: string) => OPTIONS[recordType as keyof typeof OPTIONS];
// The same object for the same record type and mail state, for the same reason.
const cache = new Map<string, unknown>();
const withMail = (recordType: string) => {
  const key = `${recordType}:${mail.sender}`;
  if (!cache.has(key)) cache.set(key, { ...optionsFor(recordType), mail });
  return cache.get(key);
};

vi.mock('../api/notifications.api', () => ({
  useRule: () => ({ data: undefined, isLoading: false, isError: false }),
  useSaveRule: () => ({ mutate: save, isPending: false, error: null }),
  useDeleteRule: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useRuleOptions: (recordType: string) => ({ data: withMail(recordType) }),
}));

vi.mock('@/features/records', () => ({
  useClassInfo: () => ({ data: undefined }),
  ConditionRows: () => null,
  isComplete: () => true,
}));

vi.mock('@/features/users', () => ({ RecordPicker: () => null }));

beforeEach(() => {
  save.mockReset();
  mail = { sender: true, relay: true };
});

const open = () =>
  renderWithProviders(
    <Routes>
      <Route path="/notifications/:id" element={<NotificationEditorPage />} />
    </Routes>,
    { route: '/notifications/new' },
  );

describe('notification rule editor', () => {
  it('switches to an event a status-less record type offers, and saves it without a status', async () => {
    const user = userEvent.setup();
    open();
    // The new rule starts as "User Request enters a status".
    expect(screen.getByLabelText('Status')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('A record of type'), 'Ticket');

    expect(screen.getByLabelText('…that')).toHaveValue('created');
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Ticket received');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));

    expect(screen.queryByText('Choose the status.')).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].event).toMatchObject({ kind: 'created', recordType: 'Ticket' });
    expect(save.mock.calls[0]?.[0].event).not.toHaveProperty('state');
  }, 30_000);

  it('still asks for the status when the event needs one', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText('Name'), 'Request resolved');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(screen.getByText('Choose the status.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  }, 30_000);

  it('starts a new rule switched on, and refuses Test without a test address', async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByRole('radio', { name: /^On:/ })).toBeChecked();

    await user.selectOptions(screen.getByLabelText('Status'), 'resolved');
    await user.type(screen.getByLabelText('Name'), 'Request resolved');
    await user.click(screen.getByRole('radio', { name: /^Test:/ }));
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Test mode sends only to the test address');
    expect(save).not.toHaveBeenCalled();
  }, 30_000);

  it('does not offer the bell when the only recipient is the person who raised the ticket', async () => {
    const user = userEvent.setup();
    open();
    const bell = screen.getByRole('checkbox', { name: 'Also show it in the app’s bell' });
    expect(bell).toBeDisabled();
    expect(bell).not.toBeChecked();
    expect(screen.getByText(/self-service portal, which has no bell/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Status'), 'resolved');
    await user.type(screen.getByLabelText('Name'), 'Request resolved');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(save.mock.calls[0]?.[0].inApp.on).toBe(false);
  }, 30_000);

  it('offers the managers and the team leads, says where they come from, and saves them', async () => {
    const user = userEvent.setup();
    open();
    const to = screen.getByText('To').parentElement!;
    const toBox = (name: string) => within(to).getByRole('checkbox', { name });
    expect(toBox('The agent’s manager')).not.toBeChecked();
    expect(screen.getByText(/Manager on that person’s contact record/)).toBeInTheDocument();
    expect(screen.getByText(/marked as Team leader/)).toBeInTheDocument();

    await user.click(toBox('The assigned team'));
    await user.click(toBox('The agent’s manager'));
    const cc = screen.getByText('Cc').parentElement!;
    await user.click(within(cc).getByRole('checkbox', { name: 'The team’s team leads' }));
    await user.selectOptions(screen.getByLabelText('Status'), 'resolved');
    await user.type(screen.getByLabelText('Name'), 'Escalate');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].email.to).toEqual([{ kind: 'caller' }, { kind: 'team' }, { kind: 'agent_manager' }]);
    expect(save.mock.calls[0]?.[0].email.cc).toEqual([{ kind: 'team_leads' }]);
  }, 30_000);

  it('keeps the bell for the caller’s manager, who works in the staff app', async () => {
    const user = userEvent.setup();
    open();
    const bell = screen.getByRole('checkbox', { name: 'Also show it in the app’s bell' });
    expect(bell).toBeDisabled();
    const to = screen.getByText('To').parentElement!;
    await user.click(within(to).getByRole('checkbox', { name: 'The caller’s manager' }));
    expect(bell).toBeEnabled();
    await user.click(within(to).getByRole('checkbox', { name: 'The caller' }));
    await user.click(bell);

    await user.selectOptions(screen.getByLabelText('Status'), 'resolved');
    await user.type(screen.getByLabelText('Name'), 'Tell the manager');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(save.mock.calls[0]?.[0].email.to).toEqual([{ kind: 'caller_manager' }]);
    expect(save.mock.calls[0]?.[0].inApp.on).toBe(true);
  }, 30_000);

  it('says nothing about managers and team leads where the record type has neither', async () => {
    const user = userEvent.setup();
    open();
    await user.selectOptions(screen.getByLabelText('A record of type'), 'Ticket');
    expect(screen.queryByRole('checkbox', { name: 'The agent’s manager' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Manager on that person’s contact record/)).not.toBeInTheDocument();
  }, 30_000);

  it('says mail is not set up, and does not let a rule be saved', () => {
    mail = { sender: false, relay: false };
    open();
    expect(screen.getByRole('note')).toHaveTextContent('Notification emails aren’t set up on this server yet');
    expect(screen.getByRole('button', { name: 'Create rule' })).toBeDisabled();
  }, 30_000);
});
