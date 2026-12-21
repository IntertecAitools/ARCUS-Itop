import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ListPlus, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { Button, buttonClasses, Card, Select, Tabs } from '@/components/ui';
import { DataTable, type Column } from '@/components/data-display';
import { errorMessage } from '@/lib/api-client';
import { cn, dateTimeText } from '@/lib/utils';
import {
  useAddReadyMadeRules,
  useRuleOptions,
  useRules,
  useSentEmails,
  useSetRuleStatus,
} from '../api/notifications.api';
import { MailNotice } from '../components/MailNotice';
import { sentTone } from '../lib/sent-result';
import { describeEvent, describeRecipients } from '../lib/describe';
import type { EmailStatus, Rule, SentEmail } from '../types';

/** Sent green, queued plain, failed red: iTop's send log is free text. */
const TONE_CLASS = { good: 'text-good-ink', neutral: 'text-ink-muted', bad: 'text-critical-ink' } as const;

const STATUS_OPTIONS: Array<{ value: EmailStatus; label: string }> = [
  { value: 'on', label: 'On' },
  { value: 'test', label: 'Test only' },
  { value: 'off', label: 'Off' },
];

/** Email notification rules: "when this happens, email these people". */
export function NotificationListPage() {
  const [tab, setTab] = useState<'rules' | 'sent'>('rules');
  const { data: rules, isLoading, isError, error } = useRules();
  const sent = useSentEmails(tab === 'sent');
  const setStatus = useSetRuleStatus();
  const readyMade = useAddReadyMadeRules();
  const { data: options } = useRuleOptions();
  // Ready-made rules are saved like any rule, so they need a sender address too.
  const mailMissing = options?.mail?.sender === false;
  const navigate = useNavigate();

  const addReadyMade = () => {
    if (
      window.confirm(
        'Add the ready-made rules for incidents and requests: received, assigned, updated, resolved, SLA at 75% and SLA missed? ' +
          'They start switched on, so people get these emails from now on. Rules you already have are not changed.',
      )
    ) {
      readyMade.mutate();
    }
  };

  const ruleColumns: Column<Rule>[] = [
    {
      id: 'name',
      header: 'Rule',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5 font-medium text-ink">
          {row.original.event.firesFromPlatform ? null : (
            <AlertTriangle
              className="size-4 shrink-0 text-warning"
              aria-label="Not triggered by anything done in this platform"
            />
          )}
          <span className="truncate">{row.original.name}</span>
        </span>
      ),
    },
    {
      id: 'when',
      header: 'When',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="block truncate">
          {describeEvent(row.original.event)}
          {row.original.event.hasCondition ? ' (with a condition)' : ''}
        </span>
      ),
    },
    {
      id: 'to',
      header: 'Email to',
      enableSorting: false,
      cell: ({ row }) => <span className="block truncate">{describeRecipients(row.original.email.to)}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      enableSorting: false,
      size: 130,
      cell: ({ row }) => (
        // Switching a rule on or off is the most common edit: right here.
        <div onClick={(e) => e.stopPropagation()}>
          <Select
            aria-label={`Status of ${row.original.name}`}
            className="h-8 w-28"
            value={row.original.email.status}
            disabled={setStatus.isPending}
            onChange={(e) => setStatus.mutate({ id: row.original.id, status: e.target.value as EmailStatus })}
            options={STATUS_OPTIONS}
          />
        </div>
      ),
    },
  ];

  const sentColumns: Column<SentEmail>[] = [
    { id: 'date', header: 'Sent', enableSorting: false, size: 150, cell: ({ row }) => dateTimeText(row.original.date) },
    { id: 'to', header: 'To', enableSorting: false, cell: ({ row }) => <span className="block truncate">{row.original.to || '—'}</span> },
    { id: 'subject', header: 'Subject', enableSorting: false, cell: ({ row }) => <span className="block truncate">{row.original.subject}</span> },
    { id: 'rule', header: 'Rule', enableSorting: false, cell: ({ row }) => <span className="block truncate">{row.original.rule}</span> },
    {
      id: 'result',
      header: 'Result',
      enableSorting: false,
      size: 120,
      cell: ({ row }) => (
        <span
          className={cn('block truncate', TONE_CLASS[sentTone(row.original.result)])}
          title={row.original.result}
        >
          {row.original.result || '—'}
        </span>
      ),
    },
  ];

  const errorNote = (e: unknown) => (
    <div role="alert" className="mb-4 rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink">
      {e instanceof Error ? errorMessage(e) : 'This could not be loaded.'}
    </div>
  );

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Notifications' }]}
        title="Notifications"
        description="Who gets an email when something happens. Links in them open this platform."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={addReadyMade}
              disabled={readyMade.isPending || mailMissing}
              title={mailMissing ? 'Notification emails aren’t set up on this server yet' : undefined}
            >
              <ListPlus className="me-1.5 size-4" />
              {readyMade.isPending ? 'Adding…' : 'Add ready-made rules'}
            </Button>
            <Link to="/notifications/new" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
              <Plus className="me-1.5 size-4" />
              New rule
            </Link>
          </div>
        }
      />

      <MailNotice mail={options?.mail} />

      <Tabs
        className="mb-4"
        value={tab}
        onChange={(id) => setTab(id as 'rules' | 'sent')}
        items={[
          { id: 'rules', label: 'Rules', count: rules?.length },
          { id: 'sent', label: 'Recently sent' },
        ]}
      />

      {tab === 'rules' ? (
        <>
          {isError ? errorNote(error) : null}
          {setStatus.error ? errorNote(setStatus.error) : null}
          {readyMade.error ? errorNote(readyMade.error) : null}
          {readyMade.data ? (
            <p role="status" className="mb-4 text-[13px] text-ink-muted">
              {readyMade.data.created.length
                ? `${readyMade.data.created.length} rules added.`
                : 'You already have all the ready-made rules.'}
            </p>
          ) : null}
          <Card>
            <DataTable
              data={rules ?? []}
              columns={ruleColumns}
              isLoading={isLoading}
              loadingRows={5}
              emptyTitle="No notification rules yet"
              emptyDescription="Create one to email people when tickets are created, assigned or resolved."
              onRowClick={(rule) => navigate(`/notifications/${rule.id}`)}
            />
          </Card>
          {rules?.some((r) => !r.event.firesFromPlatform) ? (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-muted">
              <AlertTriangle className="size-3.5 text-warning" aria-hidden />
              Set up by an administrator outside this platform; nothing done in this platform triggers it.
            </p>
          ) : null}
        </>
      ) : (
        <>
          {sent.isError ? errorNote(sent.error) : null}
          <Card>
            <DataTable
              data={sent.data ?? []}
              columns={sentColumns}
              isLoading={sent.isLoading}
              loadingRows={5}
              emptyTitle="No notification emails sent yet"
              onRowClick={(email) =>
                email.record ? navigate(`/records/${email.record.type}/${email.record.id}`) : undefined
              }
            />
          </Card>
        </>
      )}
    </>
  );
}
