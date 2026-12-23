import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import type {
  ImportJob,
  ImportPlan,
  ImportReport,
  ImportRequest,
  SyncSourceDetail,
  SyncSourceInput,
  UploadedTable,
} from '@/features/data-import';

const DI = (path = '') => `${env.bffUrl}/admin/data-import${path}`;

/**
 * Mock data import: reads a CSV, previews every row as a create unless its
 * first column says "existing", and keeps run reports in memory. Sync
 * sources are kept in memory too (backend/src/modules/data-import).
 */
const reports: ImportReport[] = [];
const jobs = new Map<string, ImportJob>();
const sources: SyncSourceDetail[] = [];
let nextSource = 1;

/** The mock reads CSV only; the BFF converts the other kinds. */
function readCsv(body: unknown): UploadedTable {
  const { fileName, content } = body as { fileName: string; content: string };
  const lines = atob(content).split(/\r?\n/).filter(Boolean);
  const split = (line: string) => line.split(line.includes(';') ? ';' : ',');
  return { fileName, kind: 'text', headingLine: 1, headings: split(lines[0] ?? ''), rows: lines.slice(1).map(split) };
}

function plan(className: string, request: ImportRequest): ImportPlan {
  const columns = request.columns.filter((c): c is string => c !== null);
  const rows = request.rows.map((cells, i) => {
    const existing = (cells[0] ?? '').toLowerCase().includes('existing');
    const empty = (cells[0] ?? '').trim() === '';
    return {
      line: i + 2,
      action: empty ? ('error' as const) : existing ? ('update' as const) : ('create' as const),
      ...(existing ? { id: 100 + i } : {}),
      key: request.keys.map((k) => `${k}=${cells[request.columns.indexOf(k)] ?? ''}`).join(', '),
      changes: empty ? [] : columns.map((c) => ({ field: c, from: '', to: cells[request.columns.indexOf(c)] ?? '' })),
      errors: empty ? ['The key column "name" is empty.'] : [],
    };
  });
  const count = (a: string) => rows.filter((r) => r.action === a).length;
  return {
    className,
    columns,
    keys: request.keys,
    summary: { create: count('create'), update: count('update'), unchanged: 0, error: count('error') },
    rows,
  };
}

/** Runs the mock import: the plan's rows as outcomes; the report is kept. */
function makeReport(className: string, body: ImportRequest): ImportReport {
  const p = plan(className, body);
  const now = new Date().toISOString();
  const report: ImportReport = {
    id: crypto.randomUUID(),
    className: p.className,
    fileName: body.fileName ?? '',
    startedAt: now,
    finishedAt: now,
    by: 'admin',
    summary: { created: p.summary.create, updated: p.summary.update, unchanged: 0, error: p.summary.error },
    total: p.rows.length,
    batches: 1,
    batchSize: 500,
    rows: p.rows.map(({ action, ...r }) => ({
      ...r,
      outcome: action === 'create' ? 'created' : action === 'update' ? 'updated' : action === 'unchanged' ? 'unchanged' : 'error',
      ...(action === 'create' ? { id: 500 + r.line } : {}),
    })),
  };
  reports.unshift(report);
  return report;
}

export const dataImportHandlers = [
  http.get(DI('/classes'), () =>
    HttpResponse.json({
      classes: [
        { name: 'Person', label: 'Person', kind: 'records', defaultKeys: ['email'], template: ['first_name', 'name', 'email', 'org_id->name'] },
        { name: 'Organization', label: 'Organization', kind: 'records', defaultKeys: ['name'], template: ['name', 'code', 'parent_id->name'] },
        { name: 'Server', label: 'Server', kind: 'records', defaultKeys: ['name', 'org_id->name'], template: ['name', 'org_id->name', 'status'] },
        { name: 'FAQ', label: 'FAQ', kind: 'knowledge', defaultKeys: ['title'], template: ['title', 'summary', 'description', 'category_id->name'] },
        {
          name: 'UserRequest',
          label: 'User Request',
          kind: 'historical_tickets',
          defaultKeys: ['legacy_ref'],
          template: ['legacy_ref', 'title', 'description', 'caller_id->email', 'status'],
          extraFields: [{ code: 'legacy_ref', label: 'Reference in the previous tool', required: true }],
          allowedFields: ['title', 'description', 'caller_id', 'status'],
        },
      ],
    }),
  ),

  http.post(DI('/read'), async ({ request }) => HttpResponse.json(readCsv(await request.json()))),
  http.post(`${env.bffUrl}/objects/:class/import/read`, async ({ request }) => HttpResponse.json(readCsv(await request.json()))),

  http.post(DI('/:class/preview'), async ({ params, request }) =>
    HttpResponse.json(plan(String(params['class']), (await request.json()) as ImportRequest)),
  ),

  // In the background: the mock job is done at once, its report kept.
  http.post(DI('/:class/start'), async ({ params, request }) => {
    const report = makeReport(String(params['class']), (await request.json()) as ImportRequest);
    const job: ImportJob = {
      id: crypto.randomUUID(),
      className: report.className,
      fileName: report.fileName,
      status: 'done',
      startedAt: report.startedAt,
      total: report.rows.length,
      processed: report.rows.length,
      batchesDone: 1,
      batches: 1,
      summary: report.summary,
      reportId: report.id,
    };
    jobs.set(job.id, job);
    return HttpResponse.json(job, { status: 202 });
  }),
  http.get(DI('/jobs/:id'), ({ params }) => {
    const job = jobs.get(String(params['id']));
    return job ? HttpResponse.json(job) : HttpResponse.json({ error: { code: 'not_found', message: 'No such import in progress.' } }, { status: 404 });
  }),

  http.post(DI('/:class/run'), async ({ params, request }) =>
    HttpResponse.json(makeReport(String(params['class']), (await request.json()) as ImportRequest), { status: 201 }),
  ),

  http.get(DI('/reports'), () => HttpResponse.json({ reports: reports.map(({ rows: _rows, ...r }) => r) })),

  http.get(DI('/reports/:id'), ({ params }) => {
    const report = reports.find((r) => r.id === params['id']);
    return report ? HttpResponse.json(report) : HttpResponse.json({ error: { code: 'not_found', message: 'No such import report.' } }, { status: 404 });
  }),
  http.get(DI('/reports/:id/download'), ({ params }) => {
    const report = reports.find((r) => r.id === params['id']);
    const csv = ['Line,Outcome,Record id', ...(report?.rows ?? []).map((r) => `${r.line},${r.outcome},${r.id ?? ''}`)].join('\n');
    return new HttpResponse(csv, { headers: { 'content-type': 'text/csv' } });
  }),

  http.get(DI('/sync-sources'), () => HttpResponse.json({ sources: sources.map(({ attributes: _a, logs: _l, ...s }) => s) })),
  http.post(DI('/sync-sources'), async ({ request }) => {
    const input = (await request.json()) as SyncSourceInput;
    const source: SyncSourceDetail = {
      id: nextSource++,
      name: input.name,
      description: input.description ?? '',
      status: input.status ?? 'implementation',
      targetClass: input.targetClass,
      reconciliationPolicy: 'use_attributes',
      actionOnZero: 'create',
      actionOnOne: 'update',
      actionOnMultiple: input.actionOnMultiple ?? 'error',
      deletePolicy: input.deletePolicy ?? 'ignore',
      deletePolicyUpdate: input.deletePolicyUpdate ?? '',
      deletePolicyRetention: input.deletePolicyRetention ?? 0,
      fullLoadPeriodicity: 0,
      user: 'admin',
      attributes: input.columns.map((attcode) => ({
        attcode,
        update: true,
        reconcile: input.keys.includes(attcode),
        updatePolicy: 'master_locked',
        ...(input.lookups?.[attcode] !== undefined ? { lookup: input.lookups[attcode] } : {}),
      })),
      logs: [],
    };
    sources.push(source);
    return HttpResponse.json(source, { status: 201 });
  }),
  http.get(DI('/sync-sources/:id'), ({ params }) => {
    const source = sources.find((s) => String(s.id) === params['id']);
    return source
      ? HttpResponse.json(source)
      : HttpResponse.json({ error: { code: 'not_found', message: 'Sync source was not found.' } }, { status: 404 });
  }),
  http.delete(DI('/sync-sources/:id'), ({ params }) => {
    const index = sources.findIndex((s) => String(s.id) === params['id']);
    if (index >= 0) sources.splice(index, 1);
    return HttpResponse.json({ ok: true });
  }),
  http.post(DI('/sync-sources/:id/run'), async ({ request }) => {
    const body = (await request.json()) as { rows: string[][]; simulate: boolean };
    return HttpResponse.json({
      simulated: body.simulate,
      counts: { 'Objects created': body.rows.length, 'Objects updated': 0 },
      messages: [],
    });
  }),
];
