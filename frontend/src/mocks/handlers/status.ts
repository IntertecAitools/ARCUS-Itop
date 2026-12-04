import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import type { StatusView } from '@/features/status/types';

const url = (path: string) => `${env.bffUrl}${path}`;

/** One incident being worked on and one planned maintenance window. */
export const sampleStatus: StatusView = {
  generatedAt: '2026-12-04T12:00:00Z',
  overall: 'degraded',
  components: [
    { name: 'Service desk', status: 'operational' },
    { name: 'Email intake', status: 'degraded' },
  ],
  activeIncidents: [
    {
      id: 'inc-1',
      title: 'Email intake delayed',
      impact: 'minor',
      state: 'identified',
      components: ['Email intake'],
      startedAt: '2026-12-04T10:00:00Z',
      updates: [
        { at: '2026-12-04T11:00:00Z', state: 'identified', message: 'A mail provider issue delays new tickets by email.' },
        { at: '2026-12-04T10:00:00Z', state: 'investigating', message: 'Emails arrive late.' },
      ],
    },
  ],
  maintenanceNow: [],
  upcomingMaintenance: [
    {
      id: 'm-1',
      title: 'Operating system patching',
      start: '2026-12-10T22:00:00Z',
      end: '2026-12-11T00:00:00Z',
      description: 'The service may be unavailable for up to 10 minutes.',
      components: [],
    },
  ],
  recentIncidents: [],
};

export const statusHandlers = [http.get(url('/status'), () => HttpResponse.json(sampleStatus))];
