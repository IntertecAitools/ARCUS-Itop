import { apiClient } from '@/lib/api-client';
import type { CsatSummary, DashboardOverview, DateRange } from '../types';

/** Raw BFF calls for this feature. Components use the hooks, never this file. */
export function getDashboardOverview(range: DateRange) {
  return apiClient.get<DashboardOverview>('/dashboard/overview', { query: { range } });
}

/** Customer satisfaction over the last `days` days (7 to 365). */
export function getCsatSummary(days: number) {
  return apiClient.get<CsatSummary>('/dashboard/csat', { query: { days } });
}
