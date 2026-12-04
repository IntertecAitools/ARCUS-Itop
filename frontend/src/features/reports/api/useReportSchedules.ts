import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createReportSchedule,
  deleteReportSchedule,
  getReportSchedules,
  sendReportNow,
  updateReportSchedule,
} from './reports.api';
import type { ReportScheduleInput } from '../types';

const KEY = ['report-schedules'] as const;

export function useReportSchedules() {
  return useQuery({ queryKey: KEY, queryFn: getReportSchedules });
}

function useRefreshing<A, R>(fn: (arg: A) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useSaveReportSchedule() {
  return useRefreshing(({ id, input }: { id?: string; input: ReportScheduleInput }) =>
    id ? updateReportSchedule(id, input) : createReportSchedule(input),
  );
}

export function useDeleteReportSchedule() {
  return useRefreshing((id: string) => deleteReportSchedule(id));
}

export function useSendReportNow() {
  return useRefreshing((id: string) => sendReportNow(id));
}
