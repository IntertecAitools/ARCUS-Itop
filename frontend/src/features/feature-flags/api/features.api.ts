import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import type { FeaturesResponse, FlagKey } from '../types';

/** What the catalogue says when the BFF cannot be asked (an older BFF). */
const DEFAULTS: Record<FlagKey, boolean> = {
  config_packages: false,
  field_encryption: false,
  tenant_restore: false,
  migration_import: true,
  ai_model_notices: true,
  help_tours: true,
  order_to_cash: false,
  evaluation_tenants: false,
};

/** The signed-in user's tenant flags, from GET /api/features. */
export function useFeatures() {
  return useQuery({
    queryKey: ['features'],
    queryFn: () => apiClient.get<FeaturesResponse>('/features'),
    staleTime: 60_000,
    retry: false,
  });
}

/** One flag: the BFF's answer, or the catalogue default while loading or when unanswered. */
export function useFeature(key: FlagKey): boolean {
  const { data } = useFeatures();
  return data?.flags[key] ?? DEFAULTS[key];
}
