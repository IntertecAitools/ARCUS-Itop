// feature-flags: DTOs. Mirror backend/src/platform/feature-flags/feature-flags.ts.

/** Per-tenant feature flags (PAT-07). */
export type FlagKey =
  | 'config_packages'
  | 'field_encryption'
  | 'tenant_restore'
  | 'migration_import'
  | 'ai_model_notices'
  | 'help_tours'
  | 'order_to_cash'
  | 'evaluation_tenants';

export interface FeaturesResponse {
  flags: Record<FlagKey, boolean>;
}
