import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";

import { AppError } from "../../core/errors.js";
import { RateLimiter } from "../../core/rate-limiter.js";
import { currentTenant } from "../../core/request-context.js";

/**
 * Noisy-neighbour controls (PRF-07): one customer on a shared platform can
 * use only its share. Each tenant gets
 * - a request budget per minute across every BFF instance (the shared rate
 *   store), on top of the per-user and per-client limits, and
 * - a storage quota for the files it attaches.
 *
 * TENANT_RATE_LIMIT_PER_MINUTE and TENANT_STORAGE_QUOTA_MB set the default
 * for every tenant (0 = no limit); TENANT_LIMITS overrides them per tenant:
 * "acme=rpm:3000,storageMb:20480;globex=rpm:600".
 */
export interface TenantLimitsConfig {
  requestsPerMinute: number;
  storageMb: number;
  overrides: Record<string, { requestsPerMinute?: number; storageMb?: number }>;
}

export const DEFAULT_TENANT_LIMITS: TenantLimitsConfig = { requestsPerMinute: 0, storageMb: 0, overrides: {} };

export function parseTenantLimits(raw: string): TenantLimitsConfig["overrides"] {
  const out: TenantLimitsConfig["overrides"] = {};
  for (const entry of raw.split(";").map((e) => e.trim()).filter(Boolean)) {
    const [tenant, rest] = entry.split("=").map((p) => p?.trim());
    if (!tenant || !rest) throw new Error(`TENANT_LIMITS entries must be tenant=rpm:N,storageMb:N, not "${entry}".`);
    const limits: { requestsPerMinute?: number; storageMb?: number } = {};
    for (const pair of rest.split(",")) {
      const [name, value] = pair.split(":").map((p) => p?.trim());
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) throw new Error(`TENANT_LIMITS: "${pair}" for ${tenant} is not a whole number.`);
      if (name === "rpm") limits.requestsPerMinute = n;
      else if (name === "storageMb") limits.storageMb = n;
      else throw new Error(`TENANT_LIMITS: unknown limit "${name}" (use rpm or storageMb).`);
    }
    out[tenant] = limits;
  }
  return out;
}

export function limitsFor(config: TenantLimitsConfig, tenantId: string): { requestsPerMinute: number; storageMb: number } {
  const o = config.overrides[tenantId] ?? {};
  return {
    requestsPerMinute: o.requestsPerMinute ?? config.requestsPerMinute,
    storageMb: o.storageMb ?? config.storageMb,
  };
}

/** Paths a flood must never lock out: health checks and signing in or out. */
const EXEMPT = [/^\/healthz/, /^\/api\/health/, /^\/api\/auth\//, /^\/api\/status/];

/**
 * The per-tenant request budget, after the sign-in and public-API guards
 * have bound the tenant. One limiter per distinct limit, all in the shared
 * scope "tenant-api", keyed by tenant id.
 */
export function registerTenantRateLimit(app: FastifyInstance, config: TenantLimitsConfig, now: () => number = () => Date.now()): void {
  const anyLimit = config.requestsPerMinute > 0 || Object.values(config.overrides).some((o) => (o.requestsPerMinute ?? 0) > 0);
  if (!anyLimit) return;
  const limiters = new Map<number, RateLimiter>();
  const limiterOf = (limit: number) => {
    let l = limiters.get(limit);
    if (!l) limiters.set(limit, (l = new RateLimiter(limit, 60_000, now, `tenant-api-${limit}`)));
    return l;
  };
  app.addHook("preHandler", (request, reply, done) => {
    const tenant = currentTenant();
    const path = request.url.split("?")[0] ?? "";
    if (!tenant || !path.startsWith("/api/") || EXEMPT.some((r) => r.test(path))) return done();
    const { requestsPerMinute } = limitsFor(config, tenant.id);
    if (requestsPerMinute <= 0) return done();
    const limiter = limiterOf(requestsPerMinute);
    limiter
      .allow(tenant.id)
      .then(async (ok) => {
        if (ok) return done();
        const retryAfterSeconds = Math.max(1, Math.ceil((await limiter.retryAfterMs(tenant.id)) / 1000));
        reply.header("RateLimit-Limit", String(requestsPerMinute));
        reply.header("RateLimit-Remaining", "0");
        request.log.warn({ event: "tenant_rate_limited", tenant: tenant.id, path }, "tenant request budget used up");
        done(
          new AppError("rate_limited", "Your organisation is sending too many requests right now. Try again shortly.", {
            details: { retryAfterSeconds },
          }),
        );
      })
      .catch((error: Error) => done(error));
  });
}

/** Bytes each tenant has attached. */
export interface TenantUsageStore {
  bytes(tenantId: string): Promise<number>;
  add(tenantId: string, delta: number): Promise<void>;
}

export class MemoryTenantUsageStore implements TenantUsageStore {
  private readonly used = new Map<string, number>();
  async bytes(tenantId: string): Promise<number> {
    return this.used.get(tenantId) ?? 0;
  }
  async add(tenantId: string, delta: number): Promise<void> {
    this.used.set(tenantId, Math.max(0, (this.used.get(tenantId) ?? 0) + delta));
  }
}

/** Table `bff_tenant_storage`: one counter per tenant, updated in place. */
export class MySqlTenantUsageStore implements TenantUsageStore {
  private init?: Promise<void>;
  constructor(private readonly pool: Pick<Pool, "query">) {}

  private ready(): Promise<void> {
    this.init ??= this.pool
      .query(
        `CREATE TABLE IF NOT EXISTS bff_tenant_storage (
           tenant_id VARCHAR(64) NOT NULL PRIMARY KEY,
           bytes BIGINT NOT NULL DEFAULT 0
         ) ENGINE=InnoDB`,
      )
      .then(() => undefined)
      .catch((error: unknown) => {
        this.init = undefined;
        throw error;
      });
    return this.init;
  }

  async bytes(tenantId: string): Promise<number> {
    await this.ready();
    const [rows] = await this.pool.query("SELECT bytes FROM bff_tenant_storage WHERE tenant_id = ?", [tenantId]);
    return Number((rows as { bytes: number }[])[0]?.bytes ?? 0);
  }

  async add(tenantId: string, delta: number): Promise<void> {
    await this.ready();
    await this.pool.query(
      "INSERT INTO bff_tenant_storage (tenant_id, bytes) VALUES (?, GREATEST(0, ?)) ON DUPLICATE KEY UPDATE bytes = GREATEST(0, bytes + ?)",
      [tenantId, delta, delta],
    );
  }
}

/** Refuses an upload that would take the current tenant past its storage quota. */
export class StorageQuota {
  constructor(
    private readonly config: TenantLimitsConfig,
    private readonly usage: TenantUsageStore,
  ) {}

  /** Checks and counts `bytes` against the tenant; returns how to undo it if the upload then fails. */
  async reserve(bytes: number): Promise<() => Promise<void>> {
    const tenant = currentTenant();
    if (!tenant) return async () => {};
    const { storageMb } = limitsFor(this.config, tenant.id);
    if (storageMb > 0) {
      const used = await this.usage.bytes(tenant.id);
      const quota = storageMb * 1024 * 1024;
      if (used + bytes > quota) {
        throw new AppError(
          "payload_too_large",
          `Your organisation has used its ${storageMb} MB of file storage. Remove old files or ask your provider for more.`,
          { details: { quotaBytes: quota, usedBytes: used } },
        );
      }
    }
    await this.usage.add(tenant.id, bytes);
    return () => this.usage.add(tenant.id, -bytes);
  }

  async release(bytes: number): Promise<void> {
    const tenant = currentTenant();
    if (tenant) await this.usage.add(tenant.id, -bytes);
  }

  async status(tenantId: string): Promise<{ usedBytes: number; quotaBytes: number }> {
    const { storageMb } = limitsFor(this.config, tenantId);
    return { usedBytes: await this.usage.bytes(tenantId), quotaBytes: storageMb * 1024 * 1024 };
  }
}
