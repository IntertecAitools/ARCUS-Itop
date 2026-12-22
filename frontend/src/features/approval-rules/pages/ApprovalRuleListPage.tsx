import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { buttonClasses, Card } from '@/components/ui';
import { DataTable, type Column } from '@/components/data-display';
import { useApprovalRuleOptions, useApprovalRules } from '../api/approval-rules.api';
import { describeLevels } from '../lib/describe';
import type { ApprovalRule } from '../types';
import { AppliesToNewRequests, MailNotSetUp } from '../components/Notes';

/** Approval rules: which request types need approval, and from whom. */
export function ApprovalRuleListPage() {
  const { data: rules, isLoading, isError, error } = useApprovalRules();
  const { data: options } = useApprovalRuleOptions();
  const navigate = useNavigate();

  const columns: Column<ApprovalRule>[] = [
    {
      id: 'name',
      header: 'Rule',
      enableSorting: false,
      cell: ({ row }) => <span className="block truncate font-medium text-ink">{row.original.name}</span>,
    },
    {
      id: 'requestTypes',
      header: 'Request types',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.requestTypes.length ? (
          <span className="block truncate" title={row.original.requestTypes.map((t) => `${t.service} › ${t.name}`).join('\n')}>
            {row.original.requestTypes.map((t) => t.name).join(', ')}
          </span>
        ) : (
          <span className="text-ink-muted">None yet: no request needs it</span>
        ),
    },
    {
      id: 'approvers',
      header: 'Who approves',
      enableSorting: false,
      cell: ({ row }) => {
        const who = describeLevels(row.original.levels);
        return (
          <span className="block truncate" title={who}>
            {who}
          </span>
        );
      },
    },
    {
      id: 'levels',
      header: 'Levels',
      enableSorting: false,
      size: 90,
      cell: ({ row }) => row.original.levels.length,
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Approval rules' }]}
        title="Approval rules"
        description="Which kinds of request need someone’s approval before work starts, and whose."
        actions={
          <Link to="/approval-rules/new" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
            <Plus className="me-1.5 size-4" />
            New rule
          </Link>
        }
      />

      <AppliesToNewRequests>
        A rule applies to requests raised after it is saved. Requests already raised, and approvals already under way,
        stay as they are.
      </AppliesToNewRequests>
      {options && !options.mailConfigured ? <MailNotSetUp /> : null}

      {isError ? (
        <div role="alert" className="mb-4 rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink">
          {error instanceof Error ? error.message : 'The approval rules could not be loaded.'}
        </div>
      ) : null}
      <Card>
        <DataTable
          data={rules ?? []}
          columns={columns}
          isLoading={isLoading}
          loadingRows={4}
          emptyTitle="No approval rules yet"
          emptyDescription="Without one, no request needs approval. Create one and choose the request types it covers."
          onRowClick={(rule) => navigate(`/approval-rules/${rule.id}`)}
        />
      </Card>
    </>
  );
}
