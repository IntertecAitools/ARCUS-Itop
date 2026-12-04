import { apiClient } from '@/lib/api-client';
import type { ReportSchedule, ReportScheduleInput, ReportSchedulesDto } from '../types';

/** Raw BFF calls for this feature. Components use the hooks, never this file. */

export function getReportSchedules() {
  return apiClient.get<ReportSchedulesDto>('/admin/report-schedules');
}

export function createReportSchedule(input: ReportScheduleInput) {
  return apiClient.post<ReportSchedule>('/admin/report-schedules', input);
}

export function updateReportSchedule(id: string, input: ReportScheduleInput) {
  return apiClient.put<ReportSchedule>(`/admin/report-schedules/${encodeURIComponent(id)}`, input);
}

export function deleteReportSchedule(id: string) {
  return apiClient.delete<void>(`/admin/report-schedules/${encodeURIComponent(id)}`);
}

export function sendReportNow(id: string) {
  return apiClient.post<ReportSchedule>(`/admin/report-schedules/${encodeURIComponent(id)}/send`, {});
}
