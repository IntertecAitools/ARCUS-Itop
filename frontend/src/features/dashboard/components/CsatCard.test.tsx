import { beforeAll, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import { server } from '@/mocks/server';
import { configure, renderWithProviders, screen, within } from '@/test/render';
import type { CsatSummary } from '../types';
import { CsatCard } from './CsatCard';

beforeAll(() => configure({ asyncUtilTimeout: 10_000 }));

const summary: CsatSummary = {
  days: 30,
  since: '2026-11-05',
  responses: 5,
  average: 2.2,
  satisfied: 0.4,
  distribution: [
    { score: 1, count: 2 },
    { score: 2, count: 1 },
    { score: 3, count: 1 },
    { score: 4, count: 1 },
  ],
  trend: [
    { weekStart: '2026-11-23', responses: 3, average: 1.33 },
    { weekStart: '2026-11-30', responses: 2, average: 3.5 },
  ],
  byTeam: [{ name: 'Network', responses: 3, average: 1.33, satisfied: 0 }],
  byAgent: [{ name: 'Bo', responses: 2, average: 1.5, satisfied: 0 }],
  recentComments: [
    {
      id: '1',
      ref: 'R-000001',
      title: 'Laptop',
      score: 4,
      comment: 'Quick and kind',
      ratedAt: '2026-12-03T09:00:00Z',
      team: 'Service Desk',
      agent: 'Ana',
    },
  ],
  truncated: false,
};

function serve(body: CsatSummary, seen: string[] = []) {
  server.use(
    http.get(`${env.bffUrl}/dashboard/csat`, ({ request }) => {
      seen.push(new URL(request.url).searchParams.get('days') ?? '');
      return HttpResponse.json(body);
    }),
  );
  return seen;
}

describe('CsatCard', () => {
  it('shows the average, share satisfied, responses, distribution, teams and comments', async () => {
    const seen = serve(summary);
    renderWithProviders(<CsatCard range="30d" />);
    expect(await screen.findByTestId('csat-average')).toHaveTextContent('2.2');
    expect(screen.getByTestId('csat-satisfied')).toHaveTextContent('40%');
    expect(screen.getByTestId('csat-responses')).toHaveTextContent('5');
    const distribution = screen.getByRole('region', { name: 'Ratings by score' });
    expect(within(distribution).getByLabelText('Score 1: 2')).toBeInTheDocument();
    expect(within(distribution).getByLabelText('Score 4: 1')).toBeInTheDocument();
    expect(screen.getByText('Network')).toBeInTheDocument();
    expect(screen.getByText('“Quick and kind”')).toBeInTheDocument();
    expect(screen.getByText('Ratings requesters gave in the last 30 days')).toBeInTheDocument();
    expect(seen).toEqual(['30']);
  });

  it('asks for a week at least when the dashboard shows 24 hours', async () => {
    const seen = serve({ ...summary, days: 7 });
    renderWithProviders(<CsatCard range="24h" />);
    await screen.findByTestId('csat-average');
    expect(seen).toEqual(['7']);
  });

  it('says so when nobody has rated anything yet', async () => {
    serve({
      ...summary,
      responses: 0,
      average: null,
      satisfied: null,
      distribution: summary.distribution.map((d) => ({ ...d, count: 0 })),
      byTeam: [],
      byAgent: [],
      recentComments: [],
    });
    renderWithProviders(<CsatCard range="7d" />);
    expect(await screen.findByText('No ratings yet')).toBeInTheDocument();
  });

  it('reports a failure instead of spinning', async () => {
    server.use(http.get(`${env.bffUrl}/dashboard/csat`, () => HttpResponse.json({ error: { code: 'x', message: 'x' } }, { status: 500 })));
    renderWithProviders(<CsatCard range="7d" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load customer satisfaction.');
  });
});
