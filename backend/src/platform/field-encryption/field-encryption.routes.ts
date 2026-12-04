import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { AppError } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";

const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
const policyBody = z.object({ fields: z.array(z.object({ className: identifier, field: identifier }).strict()).max(100) }).strict();
const backfillBody = z.object({ dryRun: z.boolean().default(true), limit: z.number().int().min(1).max(2_000).default(500) }).strict();

/**
 * Field-level encryption (DPP-08), under /api/admin: an administrator
 * chooses the sensitive fields of their own tenant. Reading the policy is
 * always allowed; changing it needs the field_encryption flag.
 */
export function registerFieldEncryptionRoutes(app: FastifyInstance, services: Services): void {
  const { fieldEncryption, featureFlags, client } = services;

  app.get("/api/admin/field-encryption", async () => {
    const policy = await fieldEncryption.policy();
    const tenantId = currentTenant()?.id ?? "";
    return {
      available: fieldEncryption.available,
      enabled: await featureFlags.isEnabled("field_encryption"),
      ...policy,
      keys: fieldEncryption.cipher ? await fieldEncryption.cipher.keys(tenantId) : [],
    };
  });

  /** The fields of a record type that can be marked. */
  app.get("/api/admin/field-encryption/candidates/:className", async (request) => {
    const { className } = parse(z.object({ className: identifier }), request.params, "path parameters");
    return { className, fields: fieldEncryption.candidates(className) };
  });

  app.put("/api/admin/field-encryption", async (request) => {
    await featureFlags.require("field_encryption");
    const { fields } = parse(policyBody, request.body, "request body");
    return fieldEncryption.setPolicy(fields);
  });

  /** A new data key for this tenant: new values use it, old ones still open. */
  app.post("/api/admin/field-encryption/rotate", async () => {
    await featureFlags.require("field_encryption");
    if (!fieldEncryption.cipher) throw new AppError("conflict", "No encryption key is configured.");
    const id = await fieldEncryption.cipher.rotate(currentTenant()?.id ?? "", currentCaller()?.login ?? "");
    return { current: id };
  });

  /** Encrypts values stored before a field was marked. A dry run (the default) only counts them. */
  app.post("/api/admin/field-encryption/backfill", async (request) => {
    await featureFlags.require("field_encryption");
    const options = parse(backfillBody, request.body ?? {}, "request body");
    return { dryRun: options.dryRun, fields: await fieldEncryption.backfill(client, options) };
  });
}
