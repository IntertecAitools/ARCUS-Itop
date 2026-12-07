import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import type { ReportSchedule, ReportScheduleInput, ReportSchedulesDto } from '@/features/reports';

const url = (path: string) => `${env.bffUrl}${path}`;

/** Mock report schedules: kept in memory; the next send is a rough stand-in for the BFF's computation. */
const REPORTS: ReportSchedulesDto['reports'] = [
  {
    id: 'sla-volume',
    label: 'SLA & volume summary',
    description: 'Incidents and requests raised and resolved in the period, open now, and resolution SLA breaches.',
  },
  {
    id: 'csat',
    label: 'Customer satisfaction summary',
    description: 'Ratings requesters gave in the period: average, share satisfied, by team, and their comments.',
  },
  {
    id: 'open-backlog',
    label: 'Open backlog by team',
    description: 'Open incidents and requests per team, by priority, with the oldest one’s age.',
  },
];
const ZONE = 'Asia/Dubai';

let schedules: ReportSchedule[] = [];
let counter = 0;

export function resetReportSchedulesMock(initial: ReportSchedule[] = []) {
  schedules = initial.map((s) => ({ ...s }));
  counter = 0;
}

const bad = (message: string) => HttpResponse.json({ error: { code: 'bad_request', message } }, { status: 400 });

function complete(input: ReportScheduleInput, base?: ReportSchedule): ReportSchedule {
  const now = new Date().toISOString();
  return {
    ...input,
    id: base?.id ?? `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    timeZone: input.timeZone || ZONE,
    recipients: [...new Set(input.recipients.map((r) => r.toLowerCase()))],
    nextRunAt: input.enabled ? new Date(Date.now() + 86_400_000).toISOString() : '',
    ...(base?.lastRunAt ? { lastRunAt: base.lastRunAt } : {}),
    ...(base?.lastResult ? { lastResult: base.lastResult } : {}),
    createdAt: base?.createdAt ?? now,
    updatedAt: now,
    updatedBy: 'admin',
  };
}

export const reportScheduleHandlers = [
  http.get(url('/admin/report-schedules'), () =>
    HttpResponse.json({
      items: [...schedules].sort((a, b) => a.name.localeCompare(b.name)),
      reports: REPORTS,
      mailConfigured: true,
      schedulerRunning: true,
      defaultTimeZone: ZONE,
    } satisfies ReportSchedulesDto),
  ),

  http.post(url('/admin/report-schedules'), async ({ request }) => {
    const body = (await request.json()) as ReportScheduleInput;
    if (!body.recipients?.length) return bad('Add at least one recipient.');
    const created = complete(body);
    schedules.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.put(url('/admin/report-schedules/:id'), async ({ params, request }) => {
    const existing = schedules.find((s) => s.id === params['id']);
    if (!existing) return HttpResponse.json({ error: { code: 'not_found', message: 'Not found.' } }, { status: 404 });
    const updated = complete((await request.json()) as ReportScheduleInput, existing);
    schedules = schedules.map((s) => (s.id === existing.id ? updated : s));
    return HttpResponse.json(updated);
  }),

  http.delete(url('/admin/report-schedules/:id'), ({ params }) => {
    schedules = schedules.filter((s) => s.id !== params['id']);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(url('/admin/report-schedules/:id/send'), ({ params }) => {
    const existing = schedules.find((s) => s.id === params['id']);
    if (!existing) return HttpResponse.json({ error: { code: 'not_found', message: 'Not found.' } }, { status: 404 });
    const updated: ReportSchedule = {
      ...existing,
      lastResult: { at: new Date().toISOString(), ok: true, trigger: 'manual', recipients: existing.recipients.length },
    };
    schedules = schedules.map((s) => (s.id === existing.id ? updated : s));
    return HttpResponse.json(updated);
  }),
];
