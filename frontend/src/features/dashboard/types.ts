// dashboard: feature types.
import type { PendingInfo, TicketPriority, TicketStatus } from '@/types/ticket';

/** The window the whole dashboard is scoped to. */
export type DateRange = '24h' | '7d' | '30d' | '90d';

export interface KpiDelta {
  /** Magnitude only — the arrow carries direction. */
  value: string;
  direction: 'up' | 'down' | 'flat';
  /**
   * Whether the movement is GOOD or BAD for this metric. Decided by the API,
   * not inferred from the arrow: breaches falling is good news pointing down.
   */
  intent: 'positive' | 'negative' | 'neutral';
}

export interface SparkPoint {
  label: string;
  value: number;
}

export type KpiKey = 'totalIncidents' | 'openIncidents' | 'slaBreached' | 'slaCompliance';

export interface KpiSummary {
  totalIncidents: number;
  openIncidents: number;
  slaBreached: number;
  /**
   * 0–1 ratio, formatted for display at the edge. `null` when nothing is
   * covered by an SLA — rendering 0% there would claim total failure when the
   * truth is that there is nothing to measure.
   */
  slaCompliance: number | null;
  /**
   * Optional: with no prior period to compare against there is no delta, and a
   * tile showing "0%" would imply "unchanged" rather than "unknown".
   */
  deltas?: Partial<Record<KpiKey, KpiDelta>>;
  /** Optional per-KPI micro-trend. Omitted when there is no history. */
  sparklines?: Partial<Record<KpiKey, SparkPoint[]>>;
}

export interface TrendPoint {
  /**
   * ISO day, `YYYY-MM-DD`. Deliberately machine-readable rather than a
   * pre-formatted label: the axis renders in the viewer's locale, and a
   * pre-formatted string could not be re-formatted or sorted.
   */
  date: string;
  created: number;
  resolved: number;
}

export interface CategoryBreakdown {
  key: string;
  label: string;
  value: number;
}

export interface SlaBreakdown {
  /** 0–1 ratio; `null` when nothing is under an SLA. */
  compliance: number | null;
  onTime: number;
  atRisk: number;
  breached: number;
}

export interface DashboardTicket {
  id: string;
  ref: string;
  summary: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignee?: { id: string; name: string };
  createdAt: string;
  /** Only while on hold (My Assignments): why, and the day to act again. */
  pending?: PendingInfo;
}

/** An open major incident, for the dashboard banner. */
export interface MajorIncidentSummary {
  id: string;
  ref: string;
  summary: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
}

export interface CatalogShortcut {
  id: string;
  label: string;
  description: string;
  /** Icon name resolved by the UI — the API never ships a component. */
  icon: 'access' | 'hardware' | 'software' | 'email';
}

export interface ChangeEvent {
  id: string;
  ref: string;
  title: string;
  /** ISO datetime. */
  scheduledAt: string;
  risk: 'low' | 'medium' | 'high';
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  views: number;
}

/** One queue of the viewer's open work: the rows shown, and the full count. */
export interface AssignmentQueue {
  items: DashboardTicket[];
  total: number;
}

/**
 * A change assigned to the viewer. Changes follow their own lifecycle, so the
 * status is iTop's code (for colour) and iTop's label for it (for the words),
 * not a TicketStatus.
 */
export interface DashboardChange {
  id: string;
  /** The real class, NormalChange or EmergencyChange say: the record opens under it. */
  class: string;
  ref: string;
  title: string;
  status: string;
  statusLabel: string;
  /** ISO datetime the change is planned to start; "" when not planned. */
  startDate: string;
}

/** Open work assigned to the signed-in agent, per ticket type. */
export interface MyAssignments {
  incidents: AssignmentQueue;
  requests: AssignmentQueue;
  problems: AssignmentQueue;
  changes: { items: DashboardChange[]; total: number };
}

export interface DashboardOverview {
  kpis: KpiSummary;
  trend: TrendPoint[];
  categories: CategoryBreakdown[];
  sla: SlaBreakdown;
  recentIncidents: DashboardTicket[];
  myAssignments: MyAssignments;
  /** Open major incidents; absent from older BFFs. */
  majorIncidents?: MajorIncidentSummary[];
  catalogShortcuts: CatalogShortcut[];
  changeCalendar: ChangeEvent[];
  knowledgeArticles: KnowledgeArticle[];
}

/* Customer satisfaction. Mirrors the BFF's modules/reports/reports.types.ts (CsatSummary). */

export type CsatScore = 1 | 2 | 3 | 4;

export interface CsatGroup {
  name: string;
  responses: number;
  /** Mean score, 1 to 4. */
  average: number;
  /** Share scoring 3 or 4, 0 to 1. */
  satisfied: number;
}

export interface CsatComment {
  id: string;
  ref: string;
  title: string;
  score: CsatScore;
  comment: string;
  ratedAt: string;
  team: string;
  agent: string;
}

export interface CsatSummary {
  days: number;
  since: string;
  responses: number;
  average: number | null;
  satisfied: number | null;
  distribution: Array<{ score: CsatScore; count: number }>;
  trend: Array<{ weekStart: string; responses: number; average: number | null }>;
  byTeam: CsatGroup[];
  byAgent: CsatGroup[];
  recentComments: CsatComment[];
  truncated: boolean;
}
