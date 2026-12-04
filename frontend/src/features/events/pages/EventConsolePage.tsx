import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout';
import { Badge, Card, CardBody, CardHeader, Skeleton } from '@/components/ui';
import { apiClient } from '@/lib/api-client';
import { dateTimeText } from '@/lib/utils';

/** One fault from monitoring and the incident it feeds (FUN-05). */
export interface EventCorrelation {
  key: string;
  incidentId: string;
  ref: string;
  title?: string;
  firstSeen: string;
  lastSeen: string;
  count: number;
  clearedAt?: string;
  state: 'open' | 'cleared' | 'quiet';
}

interface EventStats {
  depth: number;
  inFlight: number;
  oldestAgeSeconds: number;
  failed: number;
  queueMax: number;
  totals: { accepted: number; incidents: number; entries: number; dropped: number; refused: number };
}

const STATE: Record<EventCorrelation['state'], { label: string; tone: 'critical' | 'good' | 'neutral' }> = {
  open: { label: 'Open', tone: 'critical' },
  cleared: { label: 'Cleared', tone: 'good' },
  quiet: { label: 'Quiet', tone: 'neutral' },
};

/**
 * The event console: monitoring alerts arrive, are grouped by fault, and each
 * fault feeds one incident. Shows the queue and every recent fault with its
 * incident, its event count and whether monitoring has reported it cleared.
 */
export function EventConsolePage() {
  const stats = useQuery({ queryKey: ['events', 'stats'], queryFn: () => apiClient.get<EventStats>('/admin/events'), refetchInterval: 15_000 });
  const faults = useQuery({
    queryKey: ['events', 'correlations'],
    queryFn: async () => (await apiClient.get<{ items: EventCorrelation[] }>('/admin/events/correlations')).items,
    refetchInterval: 15_000,
  });

  return (
    <>
      <PageHeader title="Event console" description="Alerts from monitoring, grouped by fault, and the incident each fault feeds." />
      {stats.isError || faults.isError ? (
        <div role="alert" className="mb-4 rounded-card border border-line px-3 py-2 text-[13px] text-ink-secondary">
          Event intake is not switched on for this installation (EVENTS_TOKEN), or the console could not be loaded.
        </div>
      ) : null}
      {stats.data ? (
        <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Event queue">
          {[
            ['Waiting', stats.data.depth],
            ['In progress', stats.data.inFlight],
            ['Received', stats.data.totals.accepted],
            ['Incidents opened', stats.data.totals.incidents],
            ['Set aside', stats.data.failed],
          ].map(([label, value]) => (
            <div key={label} className="rounded-card border border-line bg-surface px-3 py-2">
              <dt className="text-[12px] text-ink-muted">{label}</dt>
              <dd className="text-[20px] font-semibold tabular-nums text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <Card>
        <CardHeader title="Faults" subtitle="Newest first. Repeats within the correlation window add to the same incident." />
        <CardBody>
          {faults.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : !faults.data?.length ? (
            <p className="py-6 text-center text-[13px] text-ink-muted">No events received yet.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="text-start text-ink-muted">
                <tr>
                  <th className="py-2 text-start">Fault</th>
                  <th className="text-start">Incident</th>
                  <th className="text-start">Events</th>
                  <th className="text-start">Last seen</th>
                  <th className="text-start">State</th>
                </tr>
              </thead>
              <tbody>
                {faults.data.map((f) => (
                  <tr key={f.key} className="border-t border-line">
                    <td className="py-2 text-ink">
                      {f.title ?? f.key}
                      <div className="text-[11px] text-ink-muted">{f.key.split('|')[0]}</div>
                    </td>
                    <td>
                      <Link className="text-brand underline-offset-4 hover:underline" to={`/records/Incident/${f.incidentId}`}>
                        {f.ref}
                      </Link>
                    </td>
                    <td className="tabular-nums">{f.count}</td>
                    <td>{dateTimeText(f.lastSeen)}</td>
                    <td>
                      <Badge tone={STATE[f.state].tone}>{STATE[f.state].label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </>
  );
}
