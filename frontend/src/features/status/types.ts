/** The status page's content, as GET /api/status answers it. No availability figures, by design. */
export type ComponentStatus = 'operational' | 'degraded' | 'partial_outage' | 'major_outage' | 'maintenance';
export type IncidentState = 'investigating' | 'identified' | 'monitoring' | 'resolved';

export interface StatusIncident {
  id: string;
  title: string;
  impact: 'minor' | 'major' | 'critical';
  state: IncidentState;
  components: string[];
  startedAt: string;
  resolvedAt?: string;
  updates: Array<{ at: string; state: IncidentState; message: string }>;
}

export interface StatusMaintenance {
  id: string;
  title: string;
  start: string;
  end: string;
  description: string;
  components: string[];
}

export interface StatusView {
  generatedAt: string;
  overall: ComponentStatus;
  components: Array<{ name: string; status: ComponentStatus }>;
  activeIncidents: StatusIncident[];
  maintenanceNow: StatusMaintenance[];
  upcomingMaintenance: StatusMaintenance[];
  recentIncidents: StatusIncident[];
}
