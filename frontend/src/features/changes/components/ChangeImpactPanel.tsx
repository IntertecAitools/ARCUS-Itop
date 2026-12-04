import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Building2, CalendarClock, Layers, Network, RefreshCw, Wrench } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Skeleton } from '@/components/ui';
import { KpiCard } from '@/components/data-display';
import { ImpactGraph, type RelationGraph } from '@/features/records';
import { dateTimeText } from '@/lib/utils';
import { IMPACT_DEPTH, useChangeImpact } from '../api/useChanges';
import { REACH_LABEL, REACH_TONE } from '../lib/impact';
import { TYPE_LABEL } from '../lib/labels';
import type { ChangeImpact, ImpactClash } from '../types';

const ALERT = 'rounded-card border px-3 py-2 text-[13px]';
const SELECT =
  'rounded-control border border-line-strong bg-surface px-2 py-1 text-[13px] text-ink outline-none focus:border-brand focus:ring-2 focus:ring-ring/40';

const CLASS_OF = { routine: 'RoutineChange', normal: 'NormalChange', emergency: 'EmergencyChange' } as const;

const CLASH_KIND: Record<ImpactClash['on'][number]['kind'], string> = {
  ci: 'same CI',
  service: 'same service',
  affected: 'works on an affected CI',
};

/** iTop's incident priority codes. */
const PRIORITY: Record<string, string> = { '1': 'Critical', '2': 'High', '3': 'Medium', '4': 'Low' };

/** The impact graph, in the shape the records feature draws. */
export function toRelationGraph(impact: ChangeImpact): RelationGraph {
  return {
    root: impact.graph.roots[0] ?? { class: 'FunctionalCI', id: 0 },
    roots: impact.graph.roots,
    relation: 'impacts',
    direction: 'down',
    depth: impact.depth,
    nodes: impact.graph.nodes,
    edges: impact.graph.edges,
    message: '',
  };
}

/**
 * What a change affects, a tab of the change's record screen: everything its
 * CIs impact in the CMDB, drawn from all of them at once, with the services,
 * customers, open incidents and clashing changes that follow from it. The
 * figures feed the risk question "what is affected?" (the CAB & plans tab).
 */
export function ChangeImpactPanel({ id }: { id: string }) {
  const [depth, setDepth] = useState(IMPACT_DEPTH);
  const { data, isLoading, isError, error, refresh } = useChangeImpact(id, depth);
  const graph = useMemo(() => (data ? toRelationGraph(data) : undefined), [data]);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (isError || !data) {
    return (
      <div role="alert" className={`${ALERT} border-critical/30 bg-critical-soft text-critical-ink`}>
        Couldn’t work out what this change affects. {error instanceof Error ? error.message : ''}
      </div>
    );
  }

  const offerings = data.services.length + data.applications.length;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="What this change affects"
          subtitle={`Worked out ${dateTimeText(data.computedAt)}, following ${data.depth} hop${data.depth === 1 ? '' : 's'} from its CIs`}
          action={
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[13px] text-ink">
                Depth
                <select className={SELECT} value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                  {[1, 2, 3, 5, 10].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="size-4" aria-hidden />}
                loading={refresh.isPending}
                onClick={() => refresh.mutate()}
              >
                Refresh
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
            <Badge tone={REACH_TONE[data.reach]} dot>
              {REACH_LABEL[data.reach]}
            </Badge>
            <span className="text-ink-secondary">{data.reachReason}</span>
          </div>

          {data.cisTruncated ? (
            <div role="status" className={`${ALERT} border-warning/30 bg-warning-soft text-ink`}>
              This change has more CIs than the view follows: only the first {data.cis.length} are counted.
            </div>
          ) : null}
          {refresh.isError ? (
            <div role="alert" className={`${ALERT} border-critical/30 bg-critical-soft text-critical-ink`}>
              {refresh.error instanceof Error ? refresh.error.message : 'The impact could not be worked out again.'}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard label="CIs being changed" value={String(data.cis.length)} icon={<Wrench className="size-5" />} />
            <KpiCard label="CIs affected" value={String(data.affected.length)} icon={<Network className="size-5" />} />
            <KpiCard label="Services and applications" value={String(offerings)} icon={<Layers className="size-5" />} />
            <KpiCard label="Customers" value={String(data.customers.length)} icon={<Building2 className="size-5" />} />
            <KpiCard
              label="Open incidents on them"
              value={`${data.openIncidents.length}${data.incidentsTruncated ? '+' : ''}`}
              tone={data.openIncidents.length ? 'warning' : 'good'}
              icon={<AlertTriangle className="size-5" />}
            />
            <KpiCard
              label="Clashing changes"
              value={data.scheduled ? String(data.clashes.length) : '–'}
              tone={data.clashes.length ? 'critical' : 'good'}
              icon={<CalendarClock className="size-5" />}
            />
          </div>
        </CardBody>
      </Card>

      {data.cis.length === 0 ? (
        <div role="status" className={`${ALERT} border-line bg-surface-raised text-ink`}>
          No CIs are linked to this change yet. Add them on its CIs tab, then come back here to see what they affect.
        </div>
      ) : (
        <Card>
          <CardHeader title="Impact graph" subtitle="The change's CIs on the left (highlighted), what they impact to the right" />
          <CardBody>
            <ImpactGraph
              graph={graph}
              filename={`impact-${data.ref || `change-${id}`}`}
              label={`Impact graph of ${data.ref}`}
              emptyTitle="Nothing else is impacted"
              emptyDescription="No other CI depends on this change's CIs."
            />
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ListCard
          title="Services and applications"
          count={offerings + data.businessProcesses.length}
          empty="No service or application is supported by these CIs."
        >
          {data.services.map((s) => (
            <Row key={s.id} to={`/records/Service/${s.id}`} title={s.name} meta={`Through ${s.via.join(', ')}`} />
          ))}
          {data.applications.map((a) => (
            <Row key={`app-${a.id}`} to={`/records/ApplicationSolution/${a.id}`} title={a.name} meta="Application solution" />
          ))}
          {data.businessProcesses.map((b) => (
            <Row key={`bp-${b.id}`} to={`/records/BusinessProcess/${b.id}`} title={b.name} meta="Business process" />
          ))}
        </ListCard>

        <ListCard
          title="Customers"
          count={data.customers.length}
          subtitle="Contracts in force when the change runs that cover an affected service"
          empty="No customer contract covers the affected services."
        >
          {data.customers.map((c) => (
            <Row
              key={c.id}
              to={`/records/Organization/${c.id}`}
              title={c.name}
              meta={`${c.contracts.map((k) => k.name).join(', ')} · ${c.services.map((s) => s.name).join(', ')}`}
            />
          ))}
        </ListCard>

        <ListCard
          title="Open incidents"
          count={data.openIncidents.length}
          subtitle={data.incidentsTruncated ? 'The most recent ones; there are more' : 'Not yet resolved, on the change’s or affected CIs'}
          empty="No open incident on these CIs."
        >
          {data.openIncidents.map((i) => (
            <Row
              key={i.id}
              to={`/records/Incident/${i.id}`}
              title={`${i.ref} · ${i.title}`}
              meta={`${PRIORITY[i.priority] ?? i.priority} priority · on ${i.cis.join(', ') || 'a CI'}`}
            />
          ))}
        </ListCard>

        <ListCard
          title="Clashing changes"
          count={data.clashes.length}
          subtitle="Planned at an overlapping time on the same CIs, the same services, or a CI this change affects"
          empty={data.scheduled ? 'No other change clashes with this one.' : 'Schedule the change (planned start and end) to look for clashes.'}
        >
          {data.clashes.map((c) => (
            <Row
              key={c.changeId}
              to={`/records/${CLASS_OF[c.type]}/${c.changeId}`}
              title={`${c.ref} · ${c.title}`}
              meta={`${TYPE_LABEL[c.type]} · ${dateTimeText(c.start)}${c.end ? ` – ${dateTimeText(c.end)}` : ''} · ${c.on
                .map((o) => `${CLASH_KIND[o.kind]}: ${o.name}`)
                .join('; ')}`}
            />
          ))}
        </ListCard>
      </div>
    </div>
  );
}

function ListCard({
  title,
  subtitle,
  count,
  empty,
  children,
}: {
  title: string;
  subtitle?: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  const hasRows = Array.isArray(children) ? children.flat().some(Boolean) : Boolean(children);
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} action={<Badge tone="neutral">{count}</Badge>} />
      <CardBody>
        {hasRows ? (
          <ul className="divide-y divide-line">{children}</ul>
        ) : (
          <p className="text-[13px] text-ink-muted">{empty}</p>
        )}
      </CardBody>
    </Card>
  );
}

function Row({ to, title, meta }: { to: string; title: string; meta: string }) {
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <Link to={to} className="block truncate text-[13px] font-medium text-brand-ink hover:underline">
        {title}
      </Link>
      <p className="truncate text-[12px] text-ink-muted" title={meta}>
        {meta}
      </p>
    </li>
  );
}
