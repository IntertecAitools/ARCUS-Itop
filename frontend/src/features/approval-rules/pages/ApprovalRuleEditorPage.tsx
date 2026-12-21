import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { Button, buttonClasses, Card, CardBody, CardHeader, Input, Select, Skeleton } from '@/components/ui';
import { RecordPicker } from '@/features/users';
import {
  useApprovalRule,
  useApprovalRuleOptions,
  useDeleteApprovalRule,
  useSaveApprovalRule,
} from '../api/approval-rules.api';
import { DECISION_HINT, DECISION_LABEL, hoursOf } from '../lib/describe';
import { NEW_LEVEL, toLevelInput, toState, type LevelState } from '../lib/levels';
import type { ApprovalRule, ApprovalRuleInput, ApprovalRuleOptions, Decision, Named, RuleLevelInput } from '../types';
import { AppliesToNewRequests, MailNotSetUp } from '../components/Notes';

const LABEL = 'mb-1.5 block text-[13px] font-medium text-ink';
const HINT = 'mt-1 text-[12px] text-ink-muted';
const TEXTAREA =
  'w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none ' +
  'placeholder:text-ink-muted focus:border-brand focus:ring-2 focus:ring-ring/40';
const DECISIONS: Decision[] = ['first_answer', 'all_approve', 'any_approve'];

function Section({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="mb-4">
      <CardHeader title={title} {...(subtitle ? { subtitle } : {})} {...(action ? { action } : {})} />
      <CardBody className="space-y-4">{children}</CardBody>
    </Card>
  );
}

/** Teams chosen from the options list, as removable chips and an "Add a team…" menu. */
function TeamPicker({
  label,
  teams,
  value,
  onChange,
}: {
  label: string;
  teams: ApprovalRuleOptions['teams'];
  value: Named[];
  onChange: (v: Named[]) => void;
}) {
  const chosen = new Set(value.map((t) => t.id));
  return (
    <div className="ms-6">
      {value.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-1 rounded-control bg-surface-hover px-2 py-0.5 text-[12px] text-ink">
              {t.name}
              <button type="button" aria-label={`Remove ${t.name}`} onClick={() => onChange(value.filter((x) => x.id !== t.id))}>
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <Select
        aria-label={label}
        className="w-72"
        value=""
        onChange={(e) => {
          const team = teams.find((t) => String(t.id) === e.target.value);
          if (team) onChange([...value, { id: team.id, name: team.name }]);
        }}
        options={[
          { value: '', label: 'Add a team…' },
          ...teams
            .filter((t) => !chosen.has(t.id))
            .map((t) => ({ value: String(t.id), label: t.organization ? `${t.name} (${t.organization})` : t.name })),
        ]}
      />
    </div>
  );
}

function KeptNote({ what, onRemove }: { what: string; onRemove: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-secondary">
      <span>Also: {what} set up outside this screen, which cannot be shown here. It is kept as it is.</span>
      <button type="button" className="font-medium text-brand-ink hover:underline" onClick={onRemove}>
        Remove it
      </button>
    </div>
  );
}

function LevelEditor({
  n,
  value,
  onChange,
  teams,
  teamLeadRole,
}: {
  n: number;
  value: LevelState;
  onChange: (v: LevelState) => void;
  teams: ApprovalRuleOptions['teams'];
  teamLeadRole: boolean;
}) {
  const set = (patch: Partial<LevelState>) => onChange({ ...value, ...patch });
  const id = (name: string) => `level${n}-${name}`;
  return (
    <>
      <div>
        <span className={LABEL}>Who approves</span>
        <div className="space-y-2 text-[13px] text-ink">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.manager} onChange={(e) => set({ manager: e.target.checked })} />
            The requester’s manager
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.membersOn} onChange={(e) => set({ membersOn: e.target.checked })} />
            Members of a team
          </label>
          {value.membersOn ? (
            <TeamPicker label={`Level ${n}: teams whose members approve`} teams={teams} value={value.memberTeams} onChange={(memberTeams) => set({ memberTeams })} />
          ) : null}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.leadsOn} onChange={(e) => set({ leadsOn: e.target.checked })} />
            A team’s team leads
          </label>
          {value.leadsOn ? (
            <>
              <TeamPicker label={`Level ${n}: teams whose team leads approve`} teams={teams} value={value.leadTeams} onChange={(leadTeams) => set({ leadTeams })} />
              <p className={`${HINT} ms-6`}>
                Team leads are members whose role in the team is “Team leader”.
                {teamLeadRole ? '' : ' Nobody has that role yet: tick Team leader on the Members tab of the team’s record first, or this finds nobody.'}
              </p>
            </>
          ) : null}
        </div>
        <div className="mt-3">
          <span className="mb-1 block text-[13px] text-ink">Specific people</span>
          <RecordPicker className="Person" value={value.people} onChange={(people) => set({ people })} placeholder="Add specific people…" />
        </div>
        {value.kept.length ? <KeptNote what="an approver list" onRemove={() => set({ kept: [] })} /> : null}
        <p className={HINT}>
          Approvers answer on their Approvals page, so each needs an account linked to their person record. If a level
          finds nobody (for example, the requester has no manager), that level is skipped.
        </p>
      </div>

      <fieldset>
        <legend className={LABEL}>How the level is decided</legend>
        <div className="space-y-2 text-[13px] text-ink">
          {DECISIONS.map((d) => (
            <label key={d} className="flex items-start gap-2">
              <input type="radio" className="mt-0.5" name={id('decision')} checked={value.decision === d} onChange={() => set({ decision: d })} />
              <span>
                <span className="font-medium">{DECISION_LABEL[d]}</span>
                <span className="block text-[12px] text-ink-muted">{DECISION_HINT[d]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label className="flex items-center gap-2 text-[13px] font-medium text-ink">
          <input type="checkbox" checked={value.limited} onChange={(e) => set({ limited: e.target.checked })} />
          Set a time limit
        </label>
        {value.limited ? (
          <div className="ms-6 mt-2 space-y-3 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={id('hours')}>If nobody decides within</label>
              <Input
                id={id('hours')}
                type="number"
                min={1}
                className="w-24"
                value={Number.isNaN(value.hours) ? '' : value.hours}
                onChange={(e) => set({ hours: e.target.valueAsNumber })}
              />
              <span>working hours, the request is</span>
              <Select
                aria-label={`Level ${n}: when the time is up`}
                className="w-56"
                value={value.onTimeout}
                onChange={(e) => set({ onTimeout: e.target.value as 'approve' | 'reject' })}
                options={[
                  { value: 'reject', label: 'rejected automatically' },
                  { value: 'approve', label: 'approved automatically' },
                ]}
              />
            </div>

            <label className="flex items-center gap-2">
              <input type="checkbox" checked={value.standInOn} onChange={(e) => set({ standInOn: e.target.checked })} />
              Ask a stand-in when an approver has not answered in time
            </label>
            {value.standInOn ? (
              <div className="ms-6 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={id('after')}>After</label>
                  <Input
                    id={id('after')}
                    type="number"
                    min={1}
                    max={99}
                    className="w-20"
                    value={Number.isNaN(value.afterPercent) ? '' : value.afterPercent}
                    onChange={(e) => set({ afterPercent: e.target.valueAsNumber })}
                  />
                  <span>
                    % of the time limit
                    {Number.isFinite(value.hours) && Number.isFinite(value.afterPercent)
                      ? ` (about ${hoursOf(value.afterPercent, value.hours)} working hours)`
                      : ''}
                    , also ask:
                  </span>
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={value.standInManager} onChange={(e) => set({ standInManager: e.target.checked })} />
                  The approver’s manager
                </label>
                <RecordPicker
                  className="Person"
                  value={value.standInPeople}
                  onChange={(standInPeople) => set({ standInPeople })}
                  placeholder="Or specific people…"
                />
                {value.standInKept.length ? <KeptNote what="a stand-in" onRemove={() => set({ standInKept: [] })} /> : null}
                <p className={HINT}>The stand-in can answer in the approver’s place; the approver still can too.</p>
              </div>
            ) : null}
          </div>
        ) : (
          <p className={`${HINT} ms-6`}>No time limit: the level waits until it is decided.</p>
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------ *
 * The page
 * ------------------------------------------------------------------------ */

/** `/approval-rules/new` creates a rule; `/approval-rules/:id` edits one. */
export function ApprovalRuleEditorPage() {
  const { id = '' } = useParams();
  const rule = useApprovalRule(id);
  const opts = useApprovalRuleOptions();
  if ((id !== 'new' && rule.isLoading) || opts.isLoading) {
    return <Skeleton className="h-96 w-full" />;
  }
  const failed = (id !== 'new' && (rule.isError || !rule.data)) || opts.isError || !opts.data;
  if (failed) {
    const error = rule.error ?? opts.error;
    return (
      <div role="alert" className="rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink">
        {error instanceof Error ? error.message : 'This rule could not be loaded.'}
      </div>
    );
  }
  return <RuleEditor id={id} rule={rule.data} options={opts.data!} key={rule.data?.id ?? 'new'} />;
}

function RuleEditor({ id, rule, options: opts }: { id: string; rule: ApprovalRule | undefined; options: ApprovalRuleOptions }) {
  const navigate = useNavigate();
  const save = useSaveApprovalRule(id);
  const remove = useDeleteApprovalRule();

  const [name, setName] = useState(rule?.name ?? '');
  const [description, setDescription] = useState(rule?.description ?? '');
  const [levels, setLevels] = useState<LevelState[]>(rule ? rule.levels.map(toState) : [NEW_LEVEL]);
  const [workingHoursId, setWorkingHoursId] = useState(
    String(rule?.workingHours?.id ?? (opts.workingHours.length === 1 ? opts.workingHours[0]!.id : '')),
  );
  const [requestTypeIds, setRequestTypeIds] = useState<number[]>(rule?.requestTypes.map((t) => t.id) ?? []);
  const [filter, setFilter] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // A rule may name working hours or request types the options no longer list (removed in iTop since).
  const workingHours = useMemo(() => {
    const list = [...opts.workingHours];
    if (rule?.workingHours && !list.some((w) => w.id === rule.workingHours!.id)) list.push(rule.workingHours);
    return list;
  }, [opts.workingHours, rule]);

  const services = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const groups = new Map<string, ApprovalRuleOptions['requestTypes']>();
    for (const t of opts.requestTypes) {
      if (q && !`${t.service} ${t.name}`.toLowerCase().includes(q)) continue;
      groups.set(t.service, [...(groups.get(t.service) ?? []), t]);
    }
    return [...groups];
  }, [opts.requestTypes, filter]);

  const setLevel = (i: number, value: LevelState) => setLevels(levels.map((l, j) => (j === i ? value : l)));
  const toggleType = (typeId: number) =>
    setRequestTypeIds(requestTypeIds.includes(typeId) ? requestTypeIds.filter((x) => x !== typeId) : [...requestTypeIds, typeId]);

  const submit = () => {
    if (!name.trim()) return setFormError('Give the rule a name.');
    if (!workingHoursId) return setFormError('Choose the working hours the time limits count in.');
    const built = levels.map((l, i) => toLevelInput(l, i + 1));
    const problem = built.find((b): b is string => typeof b === 'string');
    if (problem) return setFormError(problem);
    setFormError(null);
    const input: ApprovalRuleInput = {
      name: name.trim(),
      description: description.trim(),
      workingHoursId: Number(workingHoursId),
      requestTypeIds,
      levels: built as RuleLevelInput[],
    };
    save.mutate(input, { onSuccess: (saved) => navigate(`/approval-rules/${saved.id}`, { replace: true }) });
  };

  const error =
    formError ?? (save.error instanceof Error ? save.error.message : remove.error instanceof Error ? remove.error.message : null);
  const takenFrom = opts.requestTypes.filter((t) => requestTypeIds.includes(t.id) && t.rule && t.rule.id !== rule?.id);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'Approval rules', to: '/approval-rules' },
          { label: rule ? rule.name : 'New rule' },
        ]}
        title={rule ? rule.name : 'New approval rule'}
        description="Who must approve a request of these types before work on it starts."
        actions={
          <Link to="/approval-rules" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            <ArrowLeft className="me-1.5 size-4 rtl:-scale-x-100" />
            All rules
          </Link>
        }
      />

      <AppliesToNewRequests>
        Changes apply to requests raised after you save. Requests already raised, and approvals already under way,
        keep the approvers they had.
      </AppliesToNewRequests>
      {opts.mailConfigured ? null : <MailNotSetUp />}

      {error ? (
        <div role="alert" className="mb-4 rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink">
          {error}
        </div>
      ) : null}

      <Section title="Rule">
        <div>
          <label htmlFor="rule-name" className={LABEL}>
            Name
          </label>
          <Input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hardware purchases" />
        </div>
        <div>
          <label htmlFor="rule-description" className={LABEL}>
            Description (optional)
          </label>
          <textarea
            id="rule-description"
            rows={2}
            className={TEXTAREA}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this approval is for, for other administrators."
          />
        </div>
      </Section>

      <Section
        title="Request types that need this approval"
        subtitle="A request type has one approval rule; choosing one here takes it off any other rule."
      >
        {opts.requestTypes.length > 8 ? (
          <Input aria-label="Find a request type" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a request type…" />
        ) : null}
        {opts.requestTypes.length === 0 ? (
          <p className="text-[13px] text-ink-muted">There are no request types yet: add subcategories to your services first.</p>
        ) : (
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-control border border-line p-3">
            {services.map(([service, types]) => (
              <div key={service}>
                <p className="mb-1 text-[12px] font-semibold text-ink-secondary">{service || 'No service'}</p>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[13px] text-ink sm:grid-cols-2">
                  {types.map((t) => (
                    <label key={t.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={requestTypeIds.includes(t.id)} onChange={() => toggleType(t.id)} />
                      <span className="truncate">
                        {t.name}
                        {t.rule && t.rule.id !== rule?.id ? (
                          <span className="text-ink-muted"> (now: {t.rule.name})</span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {takenFrom.length ? (
          <p className="text-[12.5px] text-warning-ink">
            Saving moves {takenFrom.map((t) => `“${t.name}”`).join(', ')} from {takenFrom.length === 1 ? 'its' : 'their'} current
            rule to this one.
          </p>
        ) : null}
      </Section>

      {levels.map((level, i) => (
        <Section
          key={i}
          title={levels.length > 1 ? `Level ${i + 1}` : 'Approvers'}
          {...(i === 1 ? { subtitle: 'Asked once level 1 approves.' } : {})}
          {...(i === 1
            ? {
                action: (
                  <Button variant="ghost" size="sm" leadingIcon={<Trash2 className="size-4" />} onClick={() => setLevels(levels.slice(0, 1))}>
                    Remove level 2
                  </Button>
                ),
              }
            : {})}
        >
          <LevelEditor n={i + 1} value={level} onChange={(v) => setLevel(i, v)} teams={opts.teams} teamLeadRole={opts.teamLeadRole} />
        </Section>
      ))}
      {levels.length < 2 ? (
        <div className="mb-4">
          <Button variant="secondary" size="sm" leadingIcon={<Plus className="size-4" />} onClick={() => setLevels([...levels, NEW_LEVEL])}>
            Add a second level
          </Button>
          <p className={HINT}>For example, the manager first, then the IT team leads once the manager has approved.</p>
        </div>
      ) : null}

      <Section title="Working hours" subtitle="Time limits count only these hours.">
        {workingHours.length ? (
          <div className="sm:w-1/2">
            <Select
              aria-label="Working hours"
              value={workingHoursId}
              onChange={(e) => setWorkingHoursId(e.target.value)}
              options={[
                ...(workingHoursId ? [] : [{ value: '', label: 'Choose working hours…' }]),
                ...workingHours.map((w) => ({ value: String(w.id), label: w.name })),
              ]}
            />
          </div>
        ) : (
          <p className="text-[13px] text-ink">
            There are no working hours yet. Add them on{' '}
            <Link to="/business-hours" className="font-medium text-brand-ink hover:underline">
              Business hours
            </Link>
            , then come back.
          </p>
        )}
        <p className={HINT}>Every rule needs working hours, even without a time limit.</p>
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {rule ? (
          <Button
            variant="ghost"
            leadingIcon={<Trash2 className="size-4" />}
            loading={remove.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `Delete the rule “${rule.name}”? Requests of its types raised from now on need no approval. Approvals already under way carry on.`,
                )
              ) {
                remove.mutate(rule.id, { onSuccess: () => navigate('/approval-rules', { replace: true }) });
              }
            }}
          >
            Delete rule
          </Button>
        ) : (
          <span />
        )}
        <Button onClick={submit} loading={save.isPending}>
          {rule ? 'Save changes' : 'Create rule'}
        </Button>
      </div>
    </>
  );
}
