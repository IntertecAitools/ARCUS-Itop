import { AppError } from "../../core/errors.js";
import { currentTenant } from "../../core/request-context.js";
import type { DocStore } from "../../shared/doc-store.js";

/**
 * Per-tenant feature flags (PAT-07).
 *
 * A flag turns one product capability on or off for one customer, without a
 * release: a feature can reach a sandbox tenant first, then a pilot
 * customer, then everyone, and be switched off again for one customer
 * without touching the others.
 *
 * This is not the licence: the licence says what a customer has paid for
 * (editions.ts); a flag says what is switched on. A feature has to be both
 * licensed and on.
 *
 * The value a tenant sees, first hit wins:
 *   1. the tenant's own override,
 *   2. the platform-wide override (key "*"),
 *   3. FEATURE_FLAGS in the environment ("config_packages=on,help_tours=off"),
 *   4. the catalogue default below.
 * Platform flags (scope "platform") are about the operator's own tools and
 * have no per-tenant value: only 2 to 4 apply.
 */
export const FLAG_SCOPES = ["tenant", "platform"] as const;
export type FlagScope = (typeof FLAG_SCOPES)[number];

export interface FlagDefinition {
  label: string;
  description: string;
  default: boolean;
  scope: FlagScope;
}

export const FLAGS = {
  config_packages: {
    label: "Configuration packages",
    description: "Export and import workflows, forms, service levels, the catalogue and roles as one package, with a preview before import.",
    default: false,
    scope: "tenant",
  },
  field_encryption: {
    label: "Field-level encryption",
    description: "Encrypt the fields an administrator marks as sensitive before they are stored.",
    default: false,
    scope: "tenant",
  },
  tenant_restore: {
    label: "Tenant restore",
    description: "Compare a restored copy with the live records and put back what was lost, or copy it into a sandbox.",
    default: false,
    scope: "tenant",
  },
  migration_import: {
    label: "Migration importers",
    description: "Load people, organisations and assets exported from another service desk tool.",
    default: true,
    scope: "tenant",
  },
  ai_model_notices: {
    label: "AI model change notices",
    description: "Show administrators the AI model changes announced for their service, and the evaluation behind each.",
    default: true,
    scope: "tenant",
  },
  help_tours: {
    label: "In-product help and tours",
    description: "The help panel on every screen and the first-use tours.",
    default: true,
    scope: "tenant",
  },
  order_to_cash: {
    label: "Orders",
    description: "An order creates the customer's tenant, its licence and the invoice schedule; renewal reminders at 90, 60 and 30 days.",
    default: false,
    scope: "platform",
  },
  evaluation_tenants: {
    label: "Evaluation tenants",
    description: "Thirty-day evaluation tenants with demo data, switched off when they expire.",
    default: false,
    scope: "platform",
  },
} as const satisfies Record<string, FlagDefinition>;

export type FlagKey = keyof typeof FLAGS;
export const FLAG_KEYS = Object.keys(FLAGS) as FlagKey[];

export function isFlagKey(key: string): key is FlagKey {
  return Object.prototype.hasOwnProperty.call(FLAGS, key);
}

/** Overrides kept for one scope: a value per flag, absent = inherit. */
export type FlagOverrides = Partial<Record<FlagKey, boolean>>;

export type FlagSource = "tenant" | "platform" | "environment" | "default";

export interface FlagValue {
  key: FlagKey;
  enabled: boolean;
  source: FlagSource;
}

/** The platform-wide overrides are stored under this key. */
export const PLATFORM_KEY = "*";
const DOC_KIND = "feature-flags";

/** FEATURE_FLAGS: "a=on,b=off" (also true/false, 1/0). Unknown keys are an error: a typo would silently do nothing. */
export function parseFlagEnv(raw: string | undefined): FlagOverrides {
  const out: FlagOverrides = {};
  if (!raw?.trim()) return out;
  for (const part of raw.split(",")) {
    const [rawKey, rawValue] = part.split("=").map((s) => s?.trim() ?? "");
    if (!rawKey) continue;
    if (!isFlagKey(rawKey)) throw new Error(`FEATURE_FLAGS: unknown flag "${rawKey}". Known: ${FLAG_KEYS.join(", ")}.`);
    const value = (rawValue ?? "").toLowerCase();
    if (["on", "true", "1", "yes"].includes(value)) out[rawKey] = true;
    else if (["off", "false", "0", "no"].includes(value)) out[rawKey] = false;
    else throw new Error(`FEATURE_FLAGS: "${rawKey}" needs =on or =off.`);
  }
  return out;
}

/** The effective value of every flag for one tenant ("" = none: the platform's own address). */
export function resolveFlags(
  tenantId: string,
  overrides: { tenant?: FlagOverrides; platform?: FlagOverrides; environment?: FlagOverrides },
): FlagValue[] {
  return FLAG_KEYS.map((key) => {
    const def: FlagDefinition = FLAGS[key];
    const own = tenantId && def.scope === "tenant" ? overrides.tenant?.[key] : undefined;
    if (own !== undefined) return { key, enabled: own, source: "tenant" };
    const platform = overrides.platform?.[key];
    if (platform !== undefined) return { key, enabled: platform, source: "platform" };
    const env = overrides.environment?.[key];
    if (env !== undefined) return { key, enabled: env, source: "environment" };
    return { key, enabled: def.default, source: "default" };
  });
}

function cleanOverrides(raw: unknown): FlagOverrides {
  const out: FlagOverrides = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (isFlagKey(key) && typeof value === "boolean") out[key] = value;
  }
  return out;
}

/**
 * Reads and keeps the overrides. They live in the BFF's own database (the
 * document store, platform row ""), one document per tenant plus "*", and
 * are cached for a few seconds: flags are read on every gated request.
 */
export class FeatureFlags {
  private cache = new Map<string, { at: number; value: FlagOverrides }>();

  constructor(
    private readonly store: DocStore,
    private readonly environment: FlagOverrides = {},
    private readonly cacheMs = 5_000,
    private readonly now: () => number = Date.now,
  ) {}

  private async overrides(scopeKey: string): Promise<FlagOverrides> {
    const hit = this.cache.get(scopeKey);
    if (hit && this.now() - hit.at < this.cacheMs) return hit.value;
    const doc = await this.store.get<FlagOverrides>("", DOC_KIND, scopeKey);
    const value = cleanOverrides(doc?.body);
    this.cache.set(scopeKey, { at: this.now(), value });
    return value;
  }

  /** Every flag for a tenant, with where its value comes from. */
  async forTenant(tenantId: string): Promise<FlagValue[]> {
    const [tenant, platform] = await Promise.all([
      tenantId ? this.overrides(tenantId) : Promise.resolve({}),
      this.overrides(PLATFORM_KEY),
    ]);
    return resolveFlags(tenantId, { tenant, platform, environment: this.environment });
  }

  /** The flags of the request's tenant (none bound: the platform's own values). */
  async current(): Promise<Record<FlagKey, boolean>> {
    const values = await this.forTenant(currentTenant()?.id ?? "");
    return Object.fromEntries(values.map((v) => [v.key, v.enabled])) as Record<FlagKey, boolean>;
  }

  async isEnabled(key: FlagKey, tenantId = currentTenant()?.id ?? ""): Promise<boolean> {
    return (await this.forTenant(tenantId)).find((v) => v.key === key)!.enabled;
  }

  /** Throws 403 FEATURE_OFF when the flag is off for the request's tenant. */
  async require(key: FlagKey): Promise<void> {
    if (!(await this.isEnabled(key))) {
      throw new AppError("FEATURE_OFF", `${FLAGS[key].label} is not switched on for this service.`, { details: { feature: key } });
    }
  }

  /** The stored overrides of one scope (a tenant id, or "*"). */
  async stored(scopeKey: string): Promise<FlagOverrides> {
    return { ...(await this.overrides(scopeKey)) };
  }

  /**
   * Sets or clears overrides: true/false sets, null clears (inherit).
   * A platform flag cannot be set for one tenant.
   */
  async set(scopeKey: string, changes: Partial<Record<string, boolean | null>>, by: string): Promise<FlagOverrides> {
    const next = { ...(await this.stored(scopeKey)) };
    for (const [key, value] of Object.entries(changes)) {
      if (!isFlagKey(key)) throw new AppError("bad_request", `Unknown feature flag "${key}".`);
      if (scopeKey !== PLATFORM_KEY && FLAGS[key].scope === "platform") {
        throw new AppError("bad_request", `"${key}" is a platform flag: set it for the whole platform, not one customer.`);
      }
      if (value === null || value === undefined) delete next[key];
      else next[key] = value;
    }
    if (Object.keys(next).length) await this.store.put("", DOC_KIND, scopeKey, next, by);
    else await this.store.delete("", DOC_KIND, scopeKey);
    this.cache.delete(scopeKey);
    return next;
  }
}
