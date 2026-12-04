import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import {
  emptyNavCounts,
  emptyOverview,
  seededNavCounts,
  seededOverview,
} from '../fixtures/dashboard';
import { mockFlag } from '../storage';
import { myOpenIncidents, openMajorIncidents } from './incidents';
import type { CsatSummary } from '@/features/dashboard';

const url = (path: string) => `${env.bffUrl}${path}`;

/**
 * The mock serves an EMPTY dashboard — the honest state of an instance with no
 * tickets in it, and the state the empty views are designed against.
 *
 * Flip this to `true` for a populated screen to demo or style against.
 */
const SEEDED = false;

/**
 * One handler file per feature. Every new BFF endpoint gets a handler here, so
 * the UI keeps working with `VITE_API_MODE=mock` and nobody is blocked on the
 * backend to build a screen.
 */
export const dashboardHandlers = [
  http.get(url('/nav/counts'), () =>
    HttpResponse.json(SEEDED ? seededNavCounts : emptyNavCounts),
  ),

  http.get(url('/dashboard/overview'), () => {
    if (SEEDED) return HttpResponse.json(seededOverview);
    // The browser tests' `seeded` flag: an otherwise empty dashboard whose My
    // Assignments are the mock incidents, so a journey can click through.
    if (mockFlag('seeded')) {
      return HttpResponse.json({
        ...emptyOverview,
        myAssignments: { ...emptyOverview.myAssignments, incidents: myOpenIncidents() },
        majorIncidents: openMajorIncidents(),
      });
    }
    return HttpResponse.json(emptyOverview);
  }),

  // Customer satisfaction: empty, like the rest of the mock dashboard, unless SEEDED.
  http.get(url('/dashboard/csat'), ({ request }) => {
    const days = Number(new URL(request.url).searchParams.get('days') ?? 30);
    return HttpResponse.json(SEEDED ? seededCsat(days) : emptyCsat(days));
  }),
];

function emptyCsat(days: number): CsatSummary {
  return {
    days,
    since: new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10),
    responses: 0,
    average: null,
    satisfied: null,
    distribution: ([1, 2, 3, 4] as const).map((score) => ({ score, count: 0 })),
    trend: [],
    byTeam: [],
    byAgent: [],
    recentComments: [],
    truncated: false,
  };
}

function seededCsat(days: number): CsatSummary {
  return {
    ...emptyCsat(days),
    responses: 42,
    average: 3.3,
    satisfied: 0.81,
    distribution: [
      { score: 1, count: 3 },
      { score: 2, count: 5 },
      { score: 3, count: 12 },
      { score: 4, count: 22 },
    ],
    byTeam: [
      { name: 'Service Desk', responses: 30, average: 3.4, satisfied: 0.87 },
      { name: 'Network', responses: 12, average: 2.9, satisfied: 0.67 },
    ],
    recentComments: [
      {
        id: '12',
        ref: 'R-000012',
        title: 'New laptop',
        score: 4,
        comment: 'Quick and friendly, thank you.',
        ratedAt: new Date().toISOString(),
        team: 'Service Desk',
        agent: 'Ana Silva',
      },
    ],
  };
}
