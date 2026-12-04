import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import { server } from '@/mocks/server';
import { renderWithProviders, screen, within } from '@/test/render';
import { EventConsolePage } from './EventConsolePage';

const url = (path: string) => `${env.bffUrl}${path}`;

describe('EventConsolePage (FUN-05)', () => {
  it('shows the queue and each fault with its incident and state', async () => {
    renderWithProviders(<EventConsolePage />);
    const queue = await screen.findByRole('group', { name: 'Event queue' }).catch(() => screen.findByLabelText('Event queue'));
    expect(within(queue).getByText('Incidents opened')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'I-000101' })).toHaveAttribute('href', '/records/Incident/101');
    expect(screen.getByText('Disk /var 91% full')).toBeInTheDocument();
    expect(screen.getByText('Cleared')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });

  it('says so when event intake is off', async () => {
    server.use(http.get(url('/admin/events'), () => HttpResponse.json({ error: { code: 'not_found', message: 'No route' } }, { status: 404 })));
    renderWithProviders(<EventConsolePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/not switched on/);
  });
});
