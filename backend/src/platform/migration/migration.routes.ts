import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { badRequest, notFound } from "../../core/errors.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { findPreset, mapTable, OBJECTS, PRESETS, VENDORS } from "./presets.js";

const BODY_LIMIT = 25 * 1_048_576;
const params = z.object({ vendor: z.enum(Object.keys(VENDORS) as [string, ...string[]]), object: z.enum(OBJECTS) });
const table = z
  .object({
    fileName: z.string().max(255).optional(),
    headings: z.array(z.string().max(200)).min(1).max(300),
    rows: z.array(z.array(z.string().max(32_000))).max(50_000),
  })
  .strict();

/**
 * Migration importers (FUN-12), under /api/admin (administrators, their
 * own tenant), behind the migration_import flag. The file is read with the
 * import wizard's /read; these map the vendor's columns, then preview or
 * run through the wizard itself, so the same checks, keys and reports apply.
 */
export function registerMigrationRoutes(app: FastifyInstance, services: Services): void {
  const { dataImport, featureFlags } = services;
  const base = "/api/admin/migration";
  const gate = () => featureFlags.require("migration_import");
  const mapped = (request: { params: unknown; body: unknown }) => {
    const p = parse(params, request.params, "path parameters");
    const preset = findPreset(p.vendor, p.object);
    if (!preset) throw notFound(`There is no ${p.object} importer for ${VENDORS[p.vendor as keyof typeof VENDORS]} yet.`);
    return mapTable(preset, parse(table, request.body, "request body"));
  };

  app.get(`${base}/sources`, async () => {
    await gate();
    return {
      sources: PRESETS.map((p) => ({
        vendor: p.vendor,
        vendorName: VENDORS[p.vendor],
        object: p.object,
        className: p.className,
        source: p.source,
        columns: p.columns.map((c) => ({ target: c.target, from: c.from, required: c.required === true })),
      })),
    };
  });

  /** How the file's columns map, and the rows as they would be loaded. Writes nothing. */
  app.post(`${base}/:vendor/:object/map`, { bodyLimit: BODY_LIMIT }, async (request) => {
    await gate();
    return mapped(request);
  });

  app.post(`${base}/:vendor/:object/preview`, { bodyLimit: BODY_LIMIT }, async (request) => {
    await gate();
    const m = mapped(request);
    if (m.missing.length) throw badRequest(`The file has no column for: ${m.missing.join("; ")}.`, { missing: m.missing });
    return { mapping: { used: m.used, ignored: m.ignored }, plan: await dataImport.plan(m.className, m.request) };
  });

  app.post(`${base}/:vendor/:object/run`, { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    await gate();
    const m = mapped(request);
    if (m.missing.length) throw badRequest(`The file has no column for: ${m.missing.join("; ")}.`, { missing: m.missing });
    const report = await dataImport.run(m.className, m.request);
    reply.code(201);
    return report;
  });
}
