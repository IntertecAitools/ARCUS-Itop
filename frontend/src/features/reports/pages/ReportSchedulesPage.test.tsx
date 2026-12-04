import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { configure, renderWithProviders, screen, within } from '@/test/render';
import { resetReportSchedulesMock } from '@/mocks/handlers/report-schedules';
import type { ReportSchedule } from '../types';
import { ReportSchedulesPage } from './ReportSchedulesPage';

beforeAll(() => configure({ asyncUtilTimeout: 10_000 }));
beforeEach(() => resetReportSchedulesMock());

const existing: ReportSchedule = {
  id: '00000000-0000-4000-8000-000000000099',
  name: 'Monthly CSAT',
  report: 'csat',
  frequency: 'monthly',
  time: '09:30',
  dayOfMonth: 31,
  timeZone: 'Asia/Dubai',
  recipients: ['lead@example.com'],
  attachCsv: true,
  enabled: true,
  nextRunAt: '2026-12-31T05:30:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  updatedBy: 'admin',
};

describe('ReportSchedulesPage', () => {
  it('lists schedules with when they send', async () => {
    resetReportSchedulesMock([existing]);
    renderWithProviders(<ReportSchedulesPage />);
    const row = await screen.findByRole('listitem', { name: 'Monthly CSAT' });
    expect(within(row).getByText(/Customer satisfaction summary · Day 31 of every month at 09:30 \(Asia\/Dubai\)/)).toBeInTheDocument();
    expect(within(row).getByText(/lead@example.com/)).toBeInTheDocument();
    expect(within(row).getByText(/Never/)).toBeInTheDocument();
  });

  it('creates a weekly schedule, checking the form first', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ReportSchedulesPage />);
    expect(await screen.findByText('No scheduled reports yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New schedule' }));

    expect(screen.getByText('Give the schedule a name.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText('Name'), 'Weekly backlog');
    await user.selectOptions(screen.getByLabelText('Report'), 'open-backlog');
    await user.selectOptions(screen.getByLabelText('Day of the week'), '5');
    await user.type(screen.getByLabelText('Recipients'), 'not-an-address');
    expect(screen.getByText('Add at least one valid email address.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Recipients'));
    await user.type(screen.getByLabelText('Recipients'), 'ops@example.com, lead@example.com');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const row = await screen.findByRole('listitem', { name: 'Weekly backlog' });
    expect(within(row).getByText(/Open backlog by team · Every Friday at 08:00 \(Asia\/Dubai\)/)).toBeInTheDocument();
    expect(within(row).getByText(/ops@example.com, lead@example.com/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('send now reports the delivery; delete asks first', async () => {
    resetReportSchedulesMock([existing]);
    const user = userEvent.setup();
    renderWithProviders(<ReportSchedulesPage />);
    const row = await screen.findByRole('listitem', { name: 'Monthly CSAT' });
    await user.click(within(row).getByRole('button', { name: 'Send now' }));
    expect(await within(row).findByText('Sent to 1 recipients.')).toBeInTheDocument();
    expect(await within(row).findByText(/Sent$/)).toBeInTheDocument();

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('listitem', { name: 'Monthly CSAT' })).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('No scheduled reports yet.')).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledWith('Delete the schedule “Monthly CSAT”? It stops sending.');
    confirm.mockRestore();
  });

  it('edits a schedule into a daily one', async () => {
    resetReportSchedulesMock([existing]);
    const user = userEvent.setup();
    renderWithProviders(<ReportSchedulesPage />);
    const row = await screen.findByRole('listitem', { name: 'Monthly CSAT' });
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Monthly CSAT');
    expect(screen.getByLabelText('Day of the month')).toHaveValue(31);
    await user.selectOptions(screen.getByLabelText('Frequency'), 'daily');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Every day at 09:30/)).toBeInTheDocument();
  });
});
