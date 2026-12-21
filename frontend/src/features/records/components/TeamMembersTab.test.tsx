import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { env } from '@/config/env';
import { server } from '@/mocks/server';
import { useSessionStore } from '@/stores/session.store';
import { renderWithProviders, screen, waitFor, within } from '@/test/render';
import type { TeamMember } from '../types';
import { RecordDetailPage } from '../pages/RecordDetailPage';

const signIn = (isAdmin: boolean) =>
  useSessionStore.getState().setUser({ id: '1', login: 'x', name: 'X', email: '', role: '', isAdmin });

/** The team's record page, on its Members tab. */
async function openMembers() {
  const user = userEvent.setup();
  renderWithProviders(
    <Routes>
      <Route path="/records/:className/:id" element={<RecordDetailPage />} />
    </Routes>,
    { route: '/records/Team/7' },
  );
  await user.click(await screen.findByRole('tab', { name: 'Members' }, { timeout: 20_000 }));
  await screen.findByRole('link', { name: 'Ravi Kumar' });
  return user;
}

const row = (name: string) => screen.getByRole('link', { name }).closest('li')!;

beforeEach(() => signIn(true));
afterEach(() => useSessionStore.getState().clear());

describe('a team’s Members tab', () => {
  it('lets an administrator make a member a team leader, and stop them being one', async () => {
    const user = await openMembers();
    const ravi = await screen.findByRole('checkbox', { name: 'Ravi Kumar is a team leader' });
    const admin = screen.getByRole('checkbox', { name: 'Mock Administrator is a team leader' });
    expect(ravi).toBeChecked();
    expect(admin).not.toBeChecked();

    await user.click(admin);
    await waitFor(() => expect(admin).toBeChecked());
    await waitFor(() => expect(ravi).toBeEnabled());
    await user.click(ravi);
    await waitFor(() => expect(ravi).not.toBeChecked());
    expect(admin).toBeChecked();
  }, 40_000);

  it('shows everyone else who leads the team, without the tick boxes', async () => {
    signIn(false);
    const members: TeamMember[] = [
      { id: '1', name: 'Mock Administrator', role: 'Escalation contact', teamLeader: false },
      { id: '2', name: 'Ravi Kumar', role: 'Team leader', teamLeader: true },
    ];
    server.use(http.get(`${env.bffUrl}/teams/7`, () => HttpResponse.json({ members })));
    await openMembers();
    expect(await within(row('Ravi Kumar')).findByText('Team leader')).toBeInTheDocument();
    // Any other role is shown as it is.
    expect(within(row('Mock Administrator')).getByText('Escalation contact')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText(/An administrator chooses them/)).toBeInTheDocument();
  }, 40_000);

  it('says so when the role could not be saved, and leaves the box as it was', async () => {
    server.use(
      http.get(`${env.bffUrl}/teams/7`, () =>
        HttpResponse.json({ members: [{ id: '2', name: 'Ravi Kumar', teamLeader: false }] }),
      ),
      http.patch(`${env.bffUrl}/teams/7/members/2`, () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'You may not change this team.' } }, { status: 403 }),
      ),
    );
    const user = await openMembers();
    const ravi = await screen.findByRole('checkbox', { name: 'Ravi Kumar is a team leader' });
    await user.click(ravi);
    expect(await screen.findByRole('alert')).toHaveTextContent('The role was not saved. You may not change this team.');
    expect(ravi).not.toBeChecked();
  }, 40_000);
});
