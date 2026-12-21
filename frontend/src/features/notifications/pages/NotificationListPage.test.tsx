import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, screen } from '@/test/render';
import { NotificationListPage } from './NotificationListPage';

const add = vi.fn();
let result: { created: string[]; existing: string[] } | undefined;
let mail = { sender: true, relay: true };
const WITH_MAIL = { recordTypes: [], mail: { sender: true, relay: true } };
const WITHOUT_MAIL = { recordTypes: [], mail: { sender: false, relay: false } };

vi.mock('../api/notifications.api', () => ({
  useRules: () => ({ data: [], isLoading: false, isError: false, error: null }),
  useSentEmails: () => ({ data: [], isLoading: false, isError: false, error: null }),
  useSetRuleStatus: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useAddReadyMadeRules: () => ({ mutate: add, isPending: false, error: null, data: result }),
  useRuleOptions: () => ({ data: mail.sender ? WITH_MAIL : WITHOUT_MAIL }),
}));

beforeEach(() => {
  add.mockReset();
  result = undefined;
  mail = { sender: true, relay: true };
  vi.restoreAllMocks();
});

describe('notification rules list', () => {
  it('adds the ready-made rules only once confirmed: they start emailing people', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderWithProviders(<NotificationListPage />);
    const button = screen.getByRole('button', { name: 'Add ready-made rules' });

    await user.click(button);
    expect(add).not.toHaveBeenCalled();
    expect(confirm.mock.calls[0]?.[0]).toMatch(/start switched on/);

    confirm.mockReturnValue(true);
    await user.click(button);
    expect(add).toHaveBeenCalledOnce();
  });

  it('says how many were added, or that there was nothing to add', () => {
    result = { created: ['a', 'b'], existing: [] };
    const { unmount } = renderWithProviders(<NotificationListPage />);
    expect(screen.getByRole('status')).toHaveTextContent('2 rules added.');
    unmount();
    result = { created: [], existing: ['a', 'b'] };
    renderWithProviders(<NotificationListPage />);
    expect(screen.getByRole('status')).toHaveTextContent('You already have all the ready-made rules.');
  });

  it('says mail is not set up, and keeps the ready-made rules until it is', () => {
    mail = { sender: false, relay: false };
    renderWithProviders(<NotificationListPage />);
    expect(screen.getByRole('note')).toHaveTextContent('Notification emails aren’t set up on this server yet');
    expect(screen.getByRole('button', { name: 'Add ready-made rules' })).toBeDisabled();
  });
});
