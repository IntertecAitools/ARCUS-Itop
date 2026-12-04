import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { env } from '@/config/env';
import { server } from '@/mocks/server';
import { renderWithProviders, screen, within } from '@/test/render';
import { StatusPage } from './StatusPage';

describe('StatusPage', () => {
  it('shows the overall state, the parts of the service, incidents and planned maintenance', async () => {
    renderWithProviders(<StatusPage />, { route: '/status' });
    expect(await screen.findByText('Some parts of the service are slower or limited')).toBeInTheDocument();
    const parts = screen.getByRole('list', { name: 'Parts of the service' });
    expect(within(parts).getByText('Email intake')).toBeInTheDocument();
    expect(within(parts).getByText('Degraded')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Current incidents' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Email intake delayed' })).toBeInTheDocument();
    expect(screen.getByText(/A mail provider issue/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Operating system patching' })).toBeInTheDocument();
    expect(screen.getByText('No incidents in the last 14 days.')).toBeInTheDocument();
  });

  it('never shows availability figures', async () => {
    const { container } = renderWithProviders(<StatusPage />, { route: '/status' });
    await screen.findByText('Email intake delayed');
    expect(container.textContent).not.toMatch(/%|uptime|availability/i);
  });

  it('says all is well when nothing is going on', async () => {
    server.use(
      http.get(`${env.bffUrl}/status`, () =>
        HttpResponse.json({
          generatedAt: '2026-12-04T12:00:00Z',
          overall: 'operational',
          components: [],
          activeIncidents: [],
          maintenanceNow: [],
          upcomingMaintenance: [],
          recentIncidents: [],
        }),
      ),
    );
    renderWithProviders(<StatusPage />, { route: '/status' });
    expect(await screen.findByText('All systems are working normally')).toBeInTheDocument();
    expect(screen.getByText('No maintenance is planned.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Current incidents' })).not.toBeInTheDocument();
  });

  it('says so when the status cannot be loaded', async () => {
    server.use(http.get(`${env.bffUrl}/status`, () => HttpResponse.json({ error: { code: 'x' } }, { status: 500 })));
    renderWithProviders(<StatusPage />, { route: '/status' });
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('The status could not be loaded');
  });
});
