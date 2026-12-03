import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { EmptyState } from '@/components/feedback';
import { downloadPdf, downloadPng } from '../lib/graph-export';
import { layoutGraph, NODE_HEIGHT, NODE_WIDTH, type PlacedNode } from '../lib/graph-layout';
import type { RelationGraph } from '../types';

export interface ImpactGraphProps {
  graph: RelationGraph | undefined;
  isLoading?: boolean;
  /** Shown instead of the graph when loading failed. */
  error?: unknown;
  /** The file name an export is saved under, without extension. */
  filename: string;
  /** Accessible name of the drawing. */
  label: string;
  emptyTitle: string;
  emptyDescription: string;
  /** Controls drawn first in the toolbar (direction, depth...). */
  toolbar?: ReactNode;
}

/**
 * An impact graph, drawn in columns from its root (or roots) outwards, with
 * a toolbar to group similar records and export the drawing as PNG or PDF.
 * Every box opens its record, except a folded one ("12 × VirtualMachine",
 * many records of one class at one depth, as iTop groups them), which
 * expands in place when clicked.
 */
export function ImpactGraph({
  graph,
  isLoading,
  error,
  filename,
  label,
  emptyTitle,
  emptyDescription,
  toolbar,
}: ImpactGraphProps) {
  const [grouped, setGrouped] = useState(true);
  // Opened groups, for the graph they were opened in: a new graph starts folded.
  const [expanded, setExpanded] = useState<{ graph: unknown; keys: ReadonlySet<string> }>({
    graph: null,
    keys: new Set(),
  });
  const opened = expanded.graph === graph ? expanded.keys : EMPTY;
  const layout = useMemo(
    () => (graph ? layoutGraph(graph, { groupThreshold: grouped ? undefined : 0, expanded: opened }) : null),
    [graph, grouped, opened],
  );
  const navigate = useNavigate();
  const svgRef = useRef<SVGSVGElement>(null);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState('');

  const rootCount = layout ? layout.nodes.filter((n) => n.isRoot).length : 0;
  const records = layout ? layout.nodes.reduce((n, node) => n + (node.members?.length ?? 1), 0) - rootCount : 0;

  const open = (node: PlacedNode) => {
    if (node.members) setExpanded({ graph, keys: new Set([...opened, node.key]) });
    else navigate(`/records/${node.class}/${node.id}`);
  };

  const save = async (format: 'png' | 'pdf') => {
    if (!svgRef.current) return;
    setExporting(format);
    setExportError('');
    try {
      await (format === 'png' ? downloadPng : downloadPdf)(svgRef.current, `${filename}.${format}`);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'The graph could not be saved.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {toolbar}
        <label className="flex items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
          Group similar items
        </label>
        {layout ? (
          <span className="text-[12px] text-ink-muted">
            {records} related record{records === 1 ? '' : 's'}
          </span>
        ) : null}
        {grouped && opened.size > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setExpanded({ graph, keys: EMPTY })}>
            Fold groups again
          </Button>
        ) : null}
        {layout && layout.nodes.length > rootCount ? (
          <div className="ms-auto flex gap-2">
            {(['png', 'pdf'] as const).map((format) => (
              <Button
                key={format}
                variant="secondary"
                size="sm"
                leadingIcon={<Download className="size-4" aria-hidden />}
                loading={exporting === format}
                disabled={exporting !== null}
                onClick={() => void save(format)}
              >
                Download {format.toUpperCase()}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      {exportError ? (
        <p role="alert" className="mb-3 text-[13px] text-critical-ink">
          {exportError}
        </p>
      ) : null}

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <div
          role="alert"
          className="rounded-card border border-critical/30 bg-critical-soft px-4 py-3 text-[13px] text-critical-ink"
        >
          Couldn’t load the impact analysis. {error instanceof Error ? error.message : ''}
        </div>
      ) : !layout || layout.nodes.length <= rootCount ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        // The graph is laid out in coordinates, left to right; in an RTL
        // page its text would otherwise anchor from the other side.
        <div dir="ltr" className="overflow-auto rounded-card border border-line bg-surface">
          <svg
            ref={svgRef}
            xmlns="http://www.w3.org/2000/svg"
            width={layout.width}
            height={layout.height}
            role="img"
            aria-label={label}
          >
            <defs>
              <marker id="impact-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className="fill-ink-muted" />
              </marker>
            </defs>
            {layout.edges.map(({ from, to }, i) => {
              // Leave each box from the side facing the other one.
              const forward = to.x >= from.x;
              const x1 = forward ? from.x + NODE_WIDTH : from.x;
              const x2 = forward ? to.x : to.x + NODE_WIDTH;
              const y1 = from.y + NODE_HEIGHT / 2;
              const y2 = to.y + NODE_HEIGHT / 2;
              const bend = Math.max(30, Math.abs(x2 - x1) / 2) * (forward ? 1 : -1);
              return (
                <path
                  key={i}
                  d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`}
                  fill="none"
                  className="stroke-line-strong"
                  strokeWidth={1.25}
                  markerEnd="url(#impact-arrow)"
                />
              );
            })}
            {layout.nodes.map((node) => (
              <g
                key={node.key}
                transform={`translate(${node.x},${node.y})`}
                tabIndex={0}
                role={node.members ? 'button' : 'link'}
                aria-label={node.members ? `${node.label}, expand` : `${node.label} (${node.class})`}
                className="cursor-pointer"
                onClick={() => open(node)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') open(node);
                }}
              >
                <title>{node.members ? `${node.label} — click to show each one` : `${node.label} — ${node.class}`}</title>
                <rect
                  width={NODE_WIDTH}
                  height={NODE_HEIGHT}
                  rx={6}
                  className={node.isRoot ? 'fill-brand-soft stroke-brand' : 'fill-surface-raised stroke-line hover:stroke-brand'}
                  strokeWidth={node.isRoot ? 1.5 : 1}
                  strokeDasharray={node.members ? '4 3' : undefined}
                />
                <text x={10} y={17} className="fill-ink text-[12px] font-medium">
                  {truncate(node.label, 26)}
                </text>
                <text x={10} y={31} className="fill-ink-muted text-[10px]">
                  {node.members ? 'Grouped, click to expand' : node.class}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </>
  );
}

const EMPTY: ReadonlySet<string> = new Set();

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
