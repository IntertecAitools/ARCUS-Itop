import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/keys';
import { getCsatSummary } from './dashboard.api';

export function useCsatSummary(days: number) {
  return useQuery({
    queryKey: [...queryKeys.dashboard.all(), 'csat', days] as const,
    queryFn: () => getCsatSummary(days),
    placeholderData: (previous) => previous,
  });
}
