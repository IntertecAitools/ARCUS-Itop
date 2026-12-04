import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { fetchTranslations, localize } from '@/lib/content-language';
import { currentLanguage } from '@/lib/i18n';
import type {
  CatalogService,
  Faq,
  NewRequest,
  PortalProfile,
  PortalTicketDetail,
  PortalTicketList,
} from '../types';

/** The self-service API: the BFF scopes every call to the signed-in end user. */
const base = '/portal';

export function useMyRequests(state: 'open' | 'closed', page: number, q: string, limit = 25) {
  return useQuery({
    queryKey: ['portal', 'requests', state, page, limit, q],
    queryFn: () =>
      apiClient.get<PortalTicketList>(`${base}/requests`, { query: { state, page, limit, q: q || undefined } }),
    placeholderData: (previous) => previous,
  });
}

export function useMyRequest(id: string) {
  return useQuery({
    queryKey: ['portal', 'request', id],
    queryFn: () => apiClient.get<PortalTicketDetail>(`${base}/requests/${id}`),
    enabled: Boolean(id),
  });
}

/** Writes on one request; each answers with the updated request. */
export function useRequestActions(id: string) {
  const queryClient = useQueryClient();
  const onSuccess = (detail: PortalTicketDetail) => {
    queryClient.setQueryData(['portal', 'request', id], detail);
    queryClient.invalidateQueries({ queryKey: ['portal', 'requests'] });
  };
  return {
    comment: useMutation({
      mutationFn: (message: string) =>
        apiClient.post<PortalTicketDetail>(`${base}/requests/${id}/comments`, { message }),
      onSuccess,
    }),
    close: useMutation({
      mutationFn: (input: { satisfaction?: string; comment?: string }) =>
        apiClient.post<PortalTicketDetail>(`${base}/requests/${id}/close`, input),
      onSuccess,
    }),
    reopen: useMutation({
      mutationFn: (message: string) =>
        apiClient.post<PortalTicketDetail>(`${base}/requests/${id}/reopen`, { message }),
      onSuccess,
    }),
    cancel: useMutation({
      mutationFn: (reason: string) =>
        apiClient.post<PortalTicketDetail>(`${base}/requests/${id}/cancel`, { reason }),
      onSuccess,
    }),
  };
}

export function useCreateRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewRequest) => apiClient.post<PortalTicketDetail>(`${base}/requests`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['portal', 'requests'] }),
  });
}

export function useCatalog() {
  return useQuery({
    queryKey: ['portal', 'catalog', currentLanguage()],
    // Arabic readers get the Arabic names and descriptions where there are some (FUN-06).
    queryFn: async () => {
      const [catalog, services, items] = await Promise.all([
        apiClient.get<{ services: CatalogService[] }>(`${base}/catalog`),
        fetchTranslations('Service', true),
        fetchTranslations('ServiceSubcategory', true),
      ]);
      return catalog.services.map((s) => ({
        ...localize(s, s.id, services, { name: 'name', description: 'description' }),
        subcategories: s.subcategories.map((c) => localize(c, c.id, items, { name: 'name', description: 'description' })),
      }));
    },
    staleTime: 10 * 60_000,
  });
}

export function useFaqs(q: string) {
  return useQuery({
    queryKey: ['portal', 'faqs', q, currentLanguage()],
    queryFn: async () => {
      const [list, faqs] = await Promise.all([
        apiClient.get<{ items: Faq[] }>(`${base}/faqs`, { query: { q: q || undefined } }),
        fetchTranslations('FAQ', true),
      ]);
      return list.items.map((f) => localize(f, f.id, faqs, { title: 'title', summary: 'summary' }));
    },
    placeholderData: (previous) => previous,
  });
}

export function useFaq(id: string) {
  return useQuery({
    queryKey: ['portal', 'faq', id, currentLanguage()],
    queryFn: async () => {
      const [faq, faqs] = await Promise.all([apiClient.get<Faq>(`${base}/faqs/${id}`), fetchTranslations('FAQ', true)]);
      return localize(faq, faq.id, faqs, { title: 'title', summary: 'summary', description: 'description' });
    },
    enabled: Boolean(id),
  });
}

/** "Was this helpful?" on an article. */
export function useRateFaq(id: string) {
  return useMutation({
    mutationFn: (input: { helpful: boolean; comment: string }) => apiClient.post(`${base}/faqs/${id}/feedback`, input),
  });
}

export function useProfile() {
  return useQuery({ queryKey: ['portal', 'profile'], queryFn: () => apiClient.get<PortalProfile>(`${base}/profile`) });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { phone?: string; mobilePhone?: string }) =>
      apiClient.patch<PortalProfile>(`${base}/profile`, input),
    onSuccess: (profile) => queryClient.setQueryData(['portal', 'profile'], profile),
  });
}
