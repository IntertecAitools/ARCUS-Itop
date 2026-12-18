import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import type { ApprovalRule, ApprovalRuleInput, ApprovalRuleOptions } from '../types';

const base = '/admin/approvals/rules';
const RULES_KEY = ['admin', 'approval-rules'] as const;

export function useApprovalRules() {
  return useQuery({
    queryKey: RULES_KEY,
    queryFn: async () => (await apiClient.get<{ rules: ApprovalRule[] }>(base)).rules,
  });
}

export function useApprovalRule(id: string) {
  return useQuery({
    queryKey: [...RULES_KEY, id],
    queryFn: () => apiClient.get<ApprovalRule>(`${base}/${id}`),
    enabled: Boolean(id) && id !== 'new',
  });
}

/** Request types, working hours and teams to choose from; whether mail is set up. */
export function useApprovalRuleOptions() {
  return useQuery({
    queryKey: [...RULES_KEY, 'options'],
    queryFn: () => apiClient.get<ApprovalRuleOptions>('/admin/approvals/rule-options'),
  });
}

function useInvalidateRules() {
  const queryClient = useQueryClient();
  // The options list each request type's rule, so they go stale too.
  return () => queryClient.invalidateQueries({ queryKey: RULES_KEY });
}

export function useSaveApprovalRule(id: string) {
  const invalidate = useInvalidateRules();
  return useMutation({
    mutationFn: (input: ApprovalRuleInput) =>
      id === 'new'
        ? apiClient.post<ApprovalRule>(base, input)
        : apiClient.put<ApprovalRule>(`${base}/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteApprovalRule() {
  const invalidate = useInvalidateRules();
  return useMutation({
    mutationFn: (id: number) => apiClient.delete<null>(`${base}/${id}`),
    onSuccess: invalidate,
  });
}
