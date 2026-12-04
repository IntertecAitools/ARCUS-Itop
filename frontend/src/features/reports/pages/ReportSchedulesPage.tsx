import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardBody, CardHeader, Input, Select, Skeleton } from '@/components/ui';
import { dateTimeText } from '@/lib/utils';
import {
  useDeleteReportSchedule,
  useReportSchedules,
  useSaveReportSchedule,
  useSendReportNow,
} from '../api/useReportSchedules';
import { parseRecipients, scheduleProblem } from '../schemas';
import type { ReportFrequency, ReportKind, ReportSchedule, ReportScheduleInput, ReportSchedulesDto } from '../types';

const ALERT = 'rounded-card border px-3 py-2 text-[13px]';
const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

interface FormState {
  id?: string;
  name: string;
  report: ReportKind;
  frequency: ReportFrequency;
  time: string;
  dayOfWeek: number;
  dayOfMonth: number;
  timeZone: string;
  recipients: string;
  attachCsv: boolean;
  enabled: boolean;
}

function blank(defaultTimeZone: string): FormState {
  return {
    name: '',
    report: 'sla-volume',
    frequency: 'weekly',
    time: '08:00',
    dayOfWeek: 1,
    dayOfMonth: 1,
    timeZone: defaultTimeZone,
    recipients: '',
    attachCsv: true,
    enabled: true,
  };
}

function fromSchedule(s: ReportSchedule): FormState {
  return {
    id: s.id,
    name: s.name,
    report: s.report,
    frequency: s.frequency,
    time: s.time,
    dayOfWeek: s.dayOfWeek ?? 1,
    dayOfMonth: s.dayOfMonth ?? 1,
    timeZone: s.timeZone,
    recipients: s.recipients.join(', '),
    attachCsv: s.attachCsv,
    enabled: s.enabled,
  };
}

function toInput(f: FormState): ReportScheduleInput {
  return {
    name: f.name.trim(),
    report: f.report,
    frequency: f.frequency,
    time: f.time,
    ...(f.frequency === 'weekly' ? { dayOfWeek: f.dayOfWeek } : {}),
    ...(f.frequency === 'monthly' ? { dayOfMonth: f.dayOfMonth } : {}),
    ...(f.timeZone.trim() ? { timeZone: f.timeZone.trim() } : {}),
    recipients: parseRecipients(f.recipients),
    attachCsv: f.attachCsv,
    enabled: f.enabled,
  };
}

/**
 * Scheduled reports: built-in reports emailed to a list of people every day,
 * week or month. Per customer (tenant). Administrators only.
 */
export function ReportSchedulesPage() {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useReportSchedules();
  const [form, setForm] = useState<FormState | null>(null);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: t('dashboard.home'), to: '/' }, { label: t('reportSchedules.title') }]}
        title={t('reportSchedules.title')}
        description={t('reportSchedules.lead')}
        actions={
          data && !form ? (
            <Button size="sm" onClick={() => setForm(blank(data.defaultTimeZone))}>
              {t('reportSchedules.add')}
            </Button>
          ) : undefined
        }
      />
      {isError ? (
        <div role="alert" className={`${ALERT} mb-6 border-critical/30 bg-critical-soft text-critical-ink`}>
          {t('reportSchedules.loadError')}
        </div>
      ) : null}
      {data && !data.mailConfigured ? (
        <div role="status" className={`${ALERT} mb-4 border-warning/30 bg-warning-soft text-ink`}>
          {t('reportSchedules.noMail')}
        </div>
      ) : data && !data.schedulerRunning ? (
        <div role="status" className={`${ALERT} mb-4 border-warning/30 bg-warning-soft text-ink`}>
          {t('reportSchedules.notRunning')}
        </div>
      ) : null}

      {form && data ? <ScheduleForm data={data} initial={form} onDone={() => setForm(null)} /> : null}

      <Card>
        <CardHeader title={t('reportSchedules.title')} />
        <CardBody>
          {isLoading || !data ? (
            <Skeleton className="h-32 w-full" />
          ) : data.items.length === 0 ? (
            <p className="text-[13px] text-ink-muted">{t('reportSchedules.empty')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.items.map((s) => (
                <ScheduleRow key={s.id} schedule={s} data={data} onEdit={() => setForm(fromSchedule(s))} />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}

function useWhen() {
  const { t } = useTranslation();
  return (s: Pick<ReportSchedule, 'frequency' | 'time' | 'dayOfWeek' | 'dayOfMonth' | 'timeZone'>) => {
    const text =
      s.frequency === 'daily'
        ? t('reportSchedules.when.daily', { time: s.time })
        : s.frequency === 'weekly'
          ? t('reportSchedules.when.weekly', { day: t(`reportSchedules.days.d${s.dayOfWeek ?? 1}`), time: s.time })
          : t('reportSchedules.when.monthly', { day: s.dayOfMonth ?? 1, time: s.time });
    return `${text} (${s.timeZone})`;
  };
}

function ScheduleRow({ schedule: s, data, onEdit }: { schedule: ReportSchedule; data: ReportSchedulesDto; onEdit: () => void }) {
  const { t } = useTranslation();
  const when = useWhen();
  const send = useSendReportNow();
  const remove = useDeleteReportSchedule();
  const label = data.reports.find((r) => r.id === s.report)?.label ?? s.report;

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3" aria-label={s.name}>
      <div className="min-w-0 space-y-0.5 text-[13px]">
        <p className="font-medium text-ink">
          {s.name}{' '}
          {s.enabled ? null : <Badge>{t('reportSchedules.paused')}</Badge>}
        </p>
        <p className="text-ink-secondary">
          {label} · {when(s)}
        </p>
        <p className="text-ink-muted">
          {t('reportSchedules.recipients')}: {s.recipients.join(', ')}
        </p>
        <p className="text-ink-muted">
          {t('reportSchedules.nextRun')}: {s.nextRunAt ? dateTimeText(s.nextRunAt) : '—'} · {t('reportSchedules.lastRun')}:{' '}
          {s.lastResult ? (
            <span className={s.lastResult.ok ? 'text-good-ink' : 'text-critical-ink'}>
              {dateTimeText(s.lastResult.at)} {s.lastResult.ok ? t('reportSchedules.ok') : t('reportSchedules.failed')}
              {s.lastResult.error ? ` (${s.lastResult.error})` : ''}
            </span>
          ) : (
            t('reportSchedules.never')
          )}
        </p>
        {send.isSuccess ? (
          <p role="status" className="text-good-ink">
            {t('reportSchedules.sent', { count: s.recipients.length })}
          </p>
        ) : null}
        {send.isError || remove.isError ? (
          <p role="alert" className="text-critical-ink">
            {((send.error ?? remove.error) as Error | null)?.message}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2" role="group" aria-label={t('reportSchedules.actions', { name: s.name })}>
        <Button
          size="sm"
          variant="secondary"
          loading={send.isPending}
          disabled={!data.mailConfigured}
          onClick={() => send.mutate(s.id)}
        >
          {t('reportSchedules.sendNow')}
        </Button>
        <Button size="sm" variant="secondary" onClick={onEdit}>
          {t('common.edit')}
        </Button>
        <Button
          size="sm"
          variant="danger"
          loading={remove.isPending}
          onClick={() => {
            if (window.confirm(t('reportSchedules.confirmDelete', { name: s.name }))) remove.mutate(s.id);
          }}
        >
          {t('reportSchedules.delete')}
        </Button>
      </div>
    </li>
  );
}

function ScheduleForm({ data, initial, onDone }: { data: ReportSchedulesDto; initial: FormState; onDone: () => void }) {
  const { t } = useTranslation();
  const save = useSaveReportSchedule();
  const [form, setForm] = useState<FormState>(initial);
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const input = toInput(form);
  const problem = scheduleProblem(input);
  const field = 'block text-[13px] font-medium text-ink';

  return (
    <Card className="mb-6 max-w-2xl">
      <CardHeader title={form.id ? t('reportSchedules.edit') : t('reportSchedules.add')} />
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem) return;
            save.mutate({ ...(form.id ? { id: form.id } : {}), input }, { onSuccess: onDone });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="rs-name" className={field}>
              {t('reportSchedules.name')}
            </label>
            <Input id="rs-name" value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rs-report" className={field}>
              {t('reportSchedules.report')}
            </label>
            <Select
              id="rs-report"
              value={form.report}
              onChange={(e) => set({ report: e.target.value as ReportKind })}
              options={data.reports.map((r) => ({ value: r.id, label: r.label }))}
            />
            <p className="text-[12px] text-ink-muted">{data.reports.find((r) => r.id === form.report)?.description}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="rs-frequency" className={field}>
                {t('reportSchedules.frequency')}
              </label>
              <Select
                id="rs-frequency"
                value={form.frequency}
                onChange={(e) => set({ frequency: e.target.value as ReportFrequency })}
                options={(['daily', 'weekly', 'monthly'] as const).map((f) => ({ value: f, label: t(`reportSchedules.${f}`) }))}
              />
            </div>
            {form.frequency === 'weekly' ? (
              <div className="space-y-1.5">
                <label htmlFor="rs-dow" className={field}>
                  {t('reportSchedules.dayOfWeek')}
                </label>
                <Select
                  id="rs-dow"
                  value={String(form.dayOfWeek)}
                  onChange={(e) => set({ dayOfWeek: Number(e.target.value) })}
                  options={DAYS.map((d) => ({ value: String(d), label: t(`reportSchedules.days.d${d}`) }))}
                />
              </div>
            ) : null}
            {form.frequency === 'monthly' ? (
              <div className="space-y-1.5">
                <label htmlFor="rs-dom" className={field}>
                  {t('reportSchedules.dayOfMonth')}
                </label>
                <Input
                  id="rs-dom"
                  type="number"
                  min={1}
                  max={31}
                  value={form.dayOfMonth}
                  onChange={(e) => set({ dayOfMonth: Number(e.target.value) })}
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <label htmlFor="rs-time" className={field}>
                {t('reportSchedules.time')}
              </label>
              <Input id="rs-time" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
            </div>
          </div>
          {form.frequency === 'monthly' ? (
            <p className="text-[12px] text-ink-muted">{t('reportSchedules.dayOfMonthHint')}</p>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="rs-zone" className={field}>
              {t('reportSchedules.timeZone')}
            </label>
            <Input
              id="rs-zone"
              dir="ltr"
              value={form.timeZone}
              placeholder={data.defaultTimeZone}
              onChange={(e) => set({ timeZone: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rs-recipients" className={field}>
              {t('reportSchedules.recipients')}
            </label>
            <textarea
              id="rs-recipients"
              dir="ltr"
              rows={3}
              className="w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              value={form.recipients}
              onChange={(e) => set({ recipients: e.target.value })}
            />
            <p className="text-[12px] text-ink-muted">{t('reportSchedules.recipientsHint')}</p>
          </div>

          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={form.attachCsv} onChange={(e) => set({ attachCsv: e.target.checked })} />
            {t('reportSchedules.attachCsv')}
          </label>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            {t('reportSchedules.enabled')}
          </label>

          {problem ? <p className="text-[12.5px] text-critical-ink">{t(problem)}</p> : null}
          {save.isError ? (
            <div role="alert" className={`${ALERT} border-critical/30 bg-critical-soft text-critical-ink`}>
              {save.error instanceof Error ? save.error.message : ''}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onDone}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={Boolean(problem)} loading={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
