import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { AppError, notFound } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { isPlatformOperator, operatorPolicy } from "../operator.js";
import { FLAG_KEYS, FLAGS, PLATFORM_KEY } from "./feature-flags.js";

const scopeParam = z.object({ scope: z.string().regex(/^(platform|[a-z0-9][a-z0-9-]{0,62})$/) });
const body = z.object({ flags: z.record(z.string().max(60), z.boolean().nullable()) }).strict();

/**
 * GET /api/features: the flags of the signed-in user's tenant, for the
 * screens to show or hide what is switched off.
 * /api/admin/feature-flags: the catalogue and every tenant's values. A
 * customer's administrator sees their own tenant; only the platform's
 * operator changes a value.
 */
export function registerFeatureFlagRoutes(app: FastifyInstance, services: Services): void {
  const { featureFlags, tenantStore } = services;
  const policy = operatorPolicy(services.config);

  app.get("/api/features", async () => ({ flags: await featureFlags.current() }));

  app.get("/api/admin/feature-flags", async () => {
    const operator = isPlatformOperator(policy);
    const bound = currentTenant();
    const all = services.tenancy.enabled ? await tenantStore.list() : [];
    const visible = operator ? all : all.filter((t) => t.id === bound?.id);
    return {
      operator,
      catalogue: FLAG_KEYS.map((key) => ({ key, ...FLAGS[key] })),
      platform: { overrides: await featureFlags.stored(PLATFORM_KEY), values: await featureFlags.forTenant("") },
      tenants: await Promise.all(
        visible.map(async (t) => ({
          id: t.id,
          name: t.name,
          overrides: await featureFlags.stored(t.id),
          values: await featureFlags.forTenant(t.id),
        })),
      ),
    };
  });

  app.put("/api/admin/feature-flags/:scope", async (request) => {
    if (!isPlatformOperator(policy)) {
      throw new AppError("forbidden", "Feature flags are set by the platform operator.");
    }
    const { scope } = parse(scopeParam, request.params, "path parameters");
    const { flags } = parse(body, request.body, "request body");
    const key = scope === "platform" ? PLATFORM_KEY : scope;
    if (key !== PLATFORM_KEY && !(await tenantStore.list()).some((t) => t.id === key)) {
      throw notFound(`No tenant ${scope}.`);
    }
    const overrides = await featureFlags.set(key, flags, currentCaller()?.login ?? "");
    return { scope, overrides, values: await featureFlags.forTenant(key === PLATFORM_KEY ? "" : key) };
  });
}
