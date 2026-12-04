import { useState } from 'react';
import { Card, CardBody } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useImpact } from '../api/useRecords';
import { CONTROL } from './FieldControls';
import { ImpactGraph } from './ImpactGraph';

/**
 * Impact analysis, iTop's "Impacts" / "Depends on" graph for a CI.
 *
 * "Impacts" follows iTop's `impacts` relation downwards: what breaks if this
 * CI does. "Depends on" follows it upwards: what this CI needs. The BFF calls
 * core/get_related; ImpactGraph draws the result, the record in the first
 * column and each further column one hop away.
 */
export function ImpactTab({ className, id }: { className: string; id: string }) {
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [depth, setDepth] = useState(5);
  const { data, isLoading, isError, error } = useImpact(className, id, direction, depth);

  return (
    <Card>
      <CardBody>
        <ImpactGraph
          graph={data}
          isLoading={isLoading}
          error={isError ? (error ?? true) : undefined}
          filename={`${direction === 'down' ? 'impacts' : 'depends-on'}-${className}-${id}`}
          label={`${direction === 'down' ? 'Impact' : 'Dependency'} graph`}
          emptyTitle={direction === 'down' ? 'Nothing is impacted' : 'Depends on nothing'}
          emptyDescription={
            direction === 'down'
              ? 'No other record is affected if this one fails.'
              : 'No dependency is recorded for this record.'
          }
          toolbar={
            <>
              <div className="flex rounded-control border border-line p-0.5" role="group" aria-label="Direction">
                {(
                  [
                    ['down', 'Impacts'],
                    ['up', 'Depends on'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={direction === value}
                    onClick={() => setDirection(value)}
                    className={cn(
                      'rounded-control px-3 py-1 text-[13px]',
                      direction === value ? 'bg-brand-soft font-medium text-brand-ink' : 'text-ink-secondary hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                Depth
                <select
                  className={cn(CONTROL, 'w-auto appearance-none')}
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                >
                  {[1, 2, 3, 5, 10, 20].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </>
          }
        />
      </CardBody>
    </Card>
  );
}
