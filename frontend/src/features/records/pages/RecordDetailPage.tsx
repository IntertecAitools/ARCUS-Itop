import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { Button, buttonClasses, Card, onTabListKeyDown, Skeleton } from '@/components/ui';
import { EmptyState } from '@/components/feedback';
import { cn } from '@/lib/utils';
import { AttachmentsPanel } from '@/features/attachments';
import { RequestApprovalCard } from '@/features/approvals';
import { TicketHandlingPanel } from '@/features/ticket-handling';
import { useApplyStimulus, useClassInfo, useRecord, useUpdateRecord } from '../api/useRecords';
import { fieldLabel, layoutFor, RecordForm } from '../components/RecordForm';
import { RelatedTab } from '../components/RelatedTab';
import { TeamMembersTab } from '../components/TeamMembersTab';
import { CaseLogTab } from '../components/CaseLogTab';
import { HistoryTab } from '../components/HistoryTab';
import { ImpactTab } from '../components/ImpactTab';
import { DeleteDialog } from '../components/DeleteDialog';
import { TransitionDialog } from '../components/TransitionDialog';
import { PendingBanner } from '../components/PendingBanner';
import { asksNextActionDate, offeredActions, requiredForTransition, transitionPrompts } from '../lib/transitions';
import { licenceFeatureRefusal, NotInEdition, useEditionFeatures } from '@/features/licensing';

/**
 * A problem's root-cause analysis and known errors, a tab of their own.
 * Lazy: only a Problem's screen pulls the problems feature in.
 */
const ProblemAnalysisPanel = lazy(() =>
  import('@/features/problems').then((m) => ({ default: m.ProblemAnalysisPanel })),
);

/**
 * A change's plans and CAB decisions, a tab of their own. Lazy, as above.
 */
const ChangeGovernancePanel = lazy(() =>
  import('@/features/changes').then((m) => ({ default: m.ChangeGovernancePanel })),
);
const ChangeImpactPanel = lazy(() =>
  import('@/features/changes').then((m) => ({ default: m.ChangeImpactPanel })),
);

/**
 * An incident's major-incident panel (declare, child incidents, stakeholder
 * updates), a tab of its own. Lazy, as above.
 */
const IncidentMajorTab = lazy(() =>
  import('@/features/incidents').then((m) => ({ default: m.IncidentMajorTab })),
);

/** Change classes with the CAB tab; on the CAB ones, approving happens there. */
const CHANGE_CLASSES = new Set(['Change', 'RoutineChange', 'NormalChange', 'EmergencyChange']);
const CAB_CLASSES = new Set(['NormalChange', 'EmergencyChange']);
const CAB_ACTIONS = new Set(['ev_approve', 'ev_notapprove']);

/**
 * One record of any class, laid out the way iTop lays it out.
 *
 * Three things come from the schema rather than from this file: the fieldsets
 * and their order, the labels, and the lifecycle actions. That is what makes
 * one screen stand in for 136 classes without any of them looking generic.
 *
 * Edits write straight through the BFF to iTop, so a change made here IS the
 * change in the system of record — there is no second step in iTop's console.
 */
export function RecordDetailPage() {
  const { className = '', id = '' } = useParams();
  const { data: info, isLoading: schemaLoading } = useClassInfo(className);
  const { data: record, isLoading, isError, error } = useRecord(className, id);
  const features = useEditionFeatures();
  const update = useUpdateRecord(className, id);
  const stimulus = useApplyStimulus(className, id);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<string>('details');
  /** The action whose form is open, when it needs input first. */
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();

  // A record reached through its parent class (a Contact that is a Person, a
  // CI that is a Server) opens as its own class: that class has the layout,
  // the fields and the tabs; the parent's would show a fraction of them.
  const ownClass = record?.class;
  useEffect(() => {
    if (ownClass && ownClass !== className) navigate(`/records/${ownClass}/${id}`, { replace: true });
  }, [ownClass, className, id, navigate]);

  /**
   * Applies an action, asking first for whatever its target state demands.
   * An action that needs nothing (close, reopen) is applied straight away.
   */
  const runAction = (action: string) => {
    if (!info || !record) return;
    // Approving a normal or emergency change is recording the CAB's decision.
    if (CAB_CLASSES.has(className) && CAB_ACTIONS.has(action)) {
      setTab('cab');
      return;
    }
    if (transitionPrompts(info, record, action).length > 0 || asksNextActionDate(info, record, action)) {
      stimulus.reset();
      setPendingAction(action);
      return;
    }
    stimulus.mutate({ stimulus: action });
  };

  /** Only writable scalars and pickers can be edited; the rest are display. */
  const editable = useMemo(
    () =>
      (info?.writable ?? []).filter((a) =>
        ['scalar', 'picker'].includes(info?.fields[a]?.ui ?? ''),
      ),
    [info],
  );

  const editableSet = useMemo(() => new Set(editable), [editable]);

  /**
   * The attributes iTop promotes to tabs, in iTop's order.
   *
   * Two different things end up here, and they need different renderers: a
   * LinkedSet is a list of other objects, while a CaseLog (`public_log`) is a
   * comment stream. Treating them alike sent a CaseLog to the links endpoint,
   * which answers 400 because it is not a relation.
   */
  const extraTabs = useMemo(() => {
    if (!info) return [] as { code: string; kind: 'related' | 'log' }[];
    const declared = info.presentation?.related ?? [];
    const rest = info.related.filter((code) => !declared.includes(code));
    return [...declared, ...rest]
      .filter((code) => info.fields[code]?.linkedAvailable !== false)
      // Only lists and logs get a tab. An abstract class such as Contact
      // declares its plain fields here (name, status, email…), which made a
      // tab of each; those belong in Details.
      .filter((code) => info.fields[code]?.ui === 'related' || info.fields[code]?.type === 'CaseLog')
      .map((code) => ({
        code,
        kind: info.fields[code]?.ui === 'related' ? ('related' as const) : ('log' as const),
      }));
  }, [info]);

  const tabFields = useMemo(() => new Set(extraTabs.map((t) => t.code)), [extraTabs]);

  const fieldsets = useMemo(() => {
    if (!info) return [];
    if (editing) return layoutFor(info, (code) => editableSet.has(code));
    // Related sets are tabs, not values: rendering one inline would print an
    // object id and tell the reader nothing.
    return layoutFor(
      info,
      (code) =>
        Boolean(record?.fields && code in record.fields) &&
        // Anything iTop gives a tab is shown there, not repeated inline: the
        // case logs are scalars, so they would otherwise appear twice.
        !tabFields.has(code) &&
        !['related', 'ignored'].includes(info.fields[code]?.ui ?? '') &&
        // An organization's "Overview" is a dashboard definition, not a value.
        info.fields[code]?.type !== 'Dashboard',
    );
  }, [info, record, editing, editableSet, tabFields]);


  /**
   * The actions available right now.
   *
   * iTop declares transitions per state, so the record's current state decides
   * what can be applied. Offering every stimulus would show buttons that
   * always fail.
   */
  const actions = useMemo(() => {
    if (!info?.lifecycle || !record) return [];
    return offeredActions(info, String(record.fields[info.lifecycle.attribute] ?? ''));
  }, [info, record]);

  // Reset the draft whenever the record reloads, so a stale edit cannot be
  // submitted over someone else's change.
  useEffect(() => {
    if (!record) return;
    const next: Record<string, string> = {};
    for (const a of editable) {
      const v = record.fields[a];
      next[a] = v === null || v === undefined ? '' : String(v);
    }
    setDraft(next);
  }, [record, editable]);

  const save = () => {
    if (!record) return;
    // Send only what changed: a full payload would rewrite untouched fields
    // and bury the real edit in iTop's change history.
    const patch: Record<string, unknown> = {};
    for (const a of editable) {
      const original = record.fields[a];
      const originalText = original === null || original === undefined ? '' : String(original);
      if (draft[a] !== originalText) patch[a] = draft[a];
    }
    if (Object.keys(patch).length === 0) {
      setEditing(false);
      return;
    }
    update.mutate(patch, { onSuccess: () => setEditing(false) });
  };

  const crumbs = [
    { label: 'Home', to: '/' },
    { label: 'Records', to: '/records' },
    { label: info?.labels?.class ?? className, to: `/records/${className}` },
    { label: `#${id}` },
  ];

  const notInEdition = licenceFeatureRefusal(error);
  if (notInEdition) return <NotInEdition feature={notInEdition.feature} />;

  if (isError) {
    return (
      <>
        <PageHeader breadcrumbs={crumbs} title="Record not found" />
        <Card>
          <EmptyState
            title={`No ${className} with id ${id}`}
            description={error instanceof Error ? error.message : undefined}
            action={
              <Link
                to={`/records/${className}`}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                Back to {className}
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  if (isLoading || schemaLoading || !record || !info) {
    return (
      <>
        <PageHeader breadcrumbs={crumbs} title="Loading…" />
        <Skeleton className="h-96" />
      </>
    );
  }

  /**
   * iTop accepts attachments on Ticket and its subclasses (its
   * itop-attachments `allowed_classes`). Attachments are a standalone class
   * joined through item_class/item_id, so they are absent from the
   * presentation metadata and get a tab of their own rather than a fieldset.
   */
  const supportsAttachments = info.name === 'Ticket' || info.inherits.includes('Ticket');

  const tabs = [
    { id: 'details', label: 'Details' },
    ...(info.name === 'Incident' ? [{ id: 'major', label: 'Major incident' }] : []),
    ...(info.name === 'Problem' ? [{ id: 'rca', label: 'Root cause' }] : []),
    ...(CHANGE_CLASSES.has(info.name)
      ? [
          { id: 'cab', label: 'CAB & plans' },
          { id: 'change-impact', label: 'Impact' },
        ]
      : []),
    ...(supportsAttachments ? [{ id: 'attachments', label: 'Attachments' }] : []),
    ...extraTabs.map(({ code }) => ({ id: code, label: fieldLabel(info, code) })),
    // iTop's impact analysis applies to configuration items.
    ...(info.isCi ? [{ id: 'impact', label: 'Impact analysis' }] : []),
    { id: 'history', label: 'History' },
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={crumbs}
        title={record.label || `${info.labels.class} #${record.id}`}
        description={`${info.labels.class} · id ${record.id}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* iTop's own actions for the record's current state. */}
            {!editing
              ? actions.map((action) => (
                  <Button
                    key={action}
                    variant="secondary"
                    size="sm"
                    loading={stimulus.isPending && stimulus.variables?.stimulus === action}
                    onClick={() => runAction(action)}
                  >
                    {info.labels.stimuli?.[action] ?? action}
                  </Button>
                ))
              : null}
            {editable.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={editing ? <X className="size-4" /> : <Pencil className="size-4" />}
                onClick={() => setEditing((e) => !e)}
              >
                {editing ? 'Cancel' : 'Edit'}
              </Button>
            ) : null}
            {editing ? (
              <Button size="sm" onClick={save} loading={update.isPending}>
                Save changes
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Trash2 className="size-4" />}
                onClick={() => setDeleting(true)}
              >
                Delete
              </Button>
            )}
            <Link
              to={`/records/${className}`}
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <ArrowLeft className="me-1.5 size-4 rtl:-scale-x-100" />
              All {info.labels.class}
            </Link>
          </div>
        }
      />

      {pendingAction ? (
        <TransitionDialog
          info={info}
          record={record}
          action={pendingAction}
          prompts={transitionPrompts(info, record, pendingAction)}
          required={requiredForTransition(info, record, pendingAction)}
          pending={stimulus.isPending}
          error={stimulus.error instanceof Error ? stimulus.error.message : undefined}
          onApply={(fields) =>
            stimulus.mutate(
              { stimulus: pendingAction, fields },
              { onSuccess: () => setPendingAction(null) },
            )
          }
          onClose={() => setPendingAction(null)}
        />
      ) : null}

      {deleting ? (
        <DeleteDialog
          className={className}
          record={record}
          onClose={() => setDeleting(false)}
          onDeleted={() => navigate(`/records/${className}`, { replace: true })}
        />
      ) : null}

      {update.isError || (stimulus.isError && !pendingAction) ? (
        <div
          role="alert"
          className="mb-4 rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink"
        >
          {(update.error ?? stimulus.error) instanceof Error
            ? (update.error ?? stimulus.error)!.message
            : 'That change could not be saved.'}
        </div>
      ) : null}

      {tabs.length > 1 ? (
        <div
          className="mb-4 flex flex-wrap gap-1 border-b border-line"
          role="tablist"
          aria-label={`${info.labels.class} sections`}
          onKeyDown={onTabListKeyDown}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={cn(
                '-mb-px border-b-2 px-3 py-2 text-[13px] transition-colors',
                tab === t.id
                  ? 'border-brand font-medium text-brand-ink'
                  : 'border-transparent text-ink-secondary hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      {className === 'UserRequest' && tab === 'details' && (!features || features.has('approvals_forms')) ? (
        <RequestApprovalCard audience="staff" requestId={id} className="mb-4" />
      ) : null}

      {(className === 'UserRequest' || className === 'Incident') && tab === 'details' ? (
        <TicketHandlingPanel ticketClass={className} id={id} className="mb-4" />
      ) : null}

      {(className === 'UserRequest' || className === 'Incident') && tab === 'details' ? (
        <PendingBanner className={className} id={id} status={String(record.fields['status'] ?? '')} />
      ) : null}

      {tab === 'major' ? (
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <IncidentMajorTab id={id} />
        </Suspense>
      ) : tab === 'rca' ? (
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <ProblemAnalysisPanel id={id} />
        </Suspense>
      ) : tab === 'cab' ? (
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <ChangeGovernancePanel id={id} />
        </Suspense>
      ) : tab === 'change-impact' ? (
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <ChangeImpactPanel id={id} />
        </Suspense>
      ) : tab === 'attachments' ? (
        <AttachmentsPanel className={className} id={id} />
      ) : tab === 'details' ? (
        <RecordForm
          info={info}
          fieldsets={fieldsets}
          editing={editing}
          values={record.fields}
          draft={draft}
          onChange={(attcode, value) => setDraft((d) => ({ ...d, [attcode]: value }))}
        />
      ) : tab === 'impact' ? (
        <ImpactTab className={className} id={id} />
      ) : tab === 'history' ? (
        <HistoryTab className={className} id={id} />
      ) : extraTabs.find((t) => t.code === tab)?.kind === 'log' ? (
        <CaseLogTab info={info} record={record} attcode={tab} />
      ) : info.name === 'Team' && tab === 'persons_list' ? (
        <TeamMembersTab info={info} id={id} attcode={tab} />
      ) : (
        <RelatedTab info={info} id={id} attcode={tab} />
      )}
    </>
  );
}
