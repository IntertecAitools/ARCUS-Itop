import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import type { StatusView } from '../types';

/** The status page's content; asked again every minute while the page is open. */
export function useServiceStatus() {
  return useQuery({
    queryKey: ['service-status'],
    queryFn: () => apiClient.get<StatusView>('/status'),
    refetchInterval: 60_000,
    retry: 1,
  });
}
