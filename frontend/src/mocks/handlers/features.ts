import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import type { FeaturesResponse } from '@/features/feature-flags';

const url = (path: string) => `${env.bffUrl}${path}`;

/** Mock feature flags: the catalogue defaults, with the help tours on. */
const FLAGS: FeaturesResponse['flags'] = {
  config_packages: true,
  field_encryption: false,
  tenant_restore: false,
  migration_import: true,
  ai_model_notices: true,
  help_tours: true,
  order_to_cash: false,
  evaluation_tenants: false,
};

export const featureHandlers = [http.get(url('/features'), () => HttpResponse.json<FeaturesResponse>({ flags: FLAGS }))];
