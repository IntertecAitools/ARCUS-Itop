import type { FastifyInstance } from "fastify";

import { parse } from "../../core/validate.js";
import { MAX_UPLOAD_BYTES } from "../../platform/transfer/table/index.js";
import { readUpload, UPLOAD_BODY_LIMIT } from "../../platform/transfer/transfer.routes.js";
import type { Services } from "../../services.js";
import {
  classParamSchema,
  idParamSchema,
  importRequestSchema,
  jobParamSchema,
  logParamSchema,
  reportParamSchema,
  syncRunSchema,
  syncSourceSchema,
} from "./data-import.schemas.js";
import type { SyncSourceInput } from "./data-import.types.js";

/**
 * A read file's rows sent back as JSON: every cell quoted, plus brackets
 * and commas, can be a few times the file (up to MAX_IMPORT_ROWS rows).
 */
const ROWS_BODY_LIMIT = 4 * MAX_UPLOAD_BYTES;

/**
 * Admin data import (a file, mapped, previewed, written through REST) and
 * recurring sync sources (iTop's Data Synchro). Under /api/admin, so the
 * auth guard keeps both to administrators.
 */
export function registerDataImportRoutes(app: FastifyInstance, services: Services): void {
  const { dataImport, syncSources } = services;
  const base = "/api/admin/data-import";
  const sourceInput = (body: unknown) => parse(syncSourceSchema, body, "request body") as SyncSourceInput;

  app.get(`${base}/classes`, async () => ({ classes: dataImport.classes() }));

  /** Reads an uploaded file of any common kind into headings and rows; nothing is kept. */
  app.post(`${base}/read`, { bodyLimit: UPLOAD_BODY_LIMIT }, async (request) => readUpload(request.body));

  /** The dry run: what the import would do to each row. Writes nothing. */
  app.post(`${base}/:class/preview`, { bodyLimit: ROWS_BODY_LIMIT }, async (request) => {
    const { class: className } = parse(classParamSchema, request.params, "path parameters");
    return dataImport.plan(className, parse(importRequestSchema, request.body, "request body"));
  });

  /** Runs it within the request: for small files and scripts. The screen uses start. */
  app.post(`${base}/:class/run`, { bodyLimit: ROWS_BODY_LIMIT }, async (request, reply) => {
    const { class: className } = parse(classParamSchema, request.params, "path parameters");
    const report = await dataImport.run(className, parse(importRequestSchema, request.body, "request body"));
    reply.code(201);
    return report;
  });

  /** Runs it in the background, in batches; answers with the job to poll. */
  app.post(`${base}/:class/start`, { bodyLimit: ROWS_BODY_LIMIT }, async (request, reply) => {
    const { class: className } = parse(classParamSchema, request.params, "path parameters");
    const job = dataImport.start(className, parse(importRequestSchema, request.body, "request body"));
    reply.code(202);
    return job;
  });

  app.get(`${base}/jobs/:id`, async (request) => {
    const { id } = parse(jobParamSchema, request.params, "path parameters");
    return dataImport.job(id);
  });

  app.get(`${base}/reports`, async () => ({ reports: await dataImport.listReports() }));

  app.get(`${base}/reports/:id`, async (request) => {
    const { id } = parse(reportParamSchema, request.params, "path parameters");
    return dataImport.report(id);
  });

  app.get(`${base}/reports/:id/download`, async (request, reply) => {
    const { id } = parse(reportParamSchema, request.params, "path parameters");
    const file = await dataImport.reportCsv(id);
    return reply
      .header("Content-Type", "text/csv;charset=utf-8")
      .header("Content-Disposition", `attachment; filename="${file.filename}"`)
      .header("X-Content-Type-Options", "nosniff")
      .send(file.csv);
  });

  // Sync sources ------------------------------------------------------------

  app.get(`${base}/sync-sources`, async () => ({ sources: await syncSources.list() }));

  app.post(`${base}/sync-sources`, async (request, reply) => {
    const created = await syncSources.create(sourceInput(request.body));
    reply.code(201);
    return created;
  });

  app.get(`${base}/sync-sources/:id`, async (request) => {
    const { id } = parse(idParamSchema, request.params, "path parameters");
    return syncSources.get(id);
  });

  app.put(`${base}/sync-sources/:id`, async (request) => {
    const { id } = parse(idParamSchema, request.params, "path parameters");
    return syncSources.update(id, sourceInput(request.body));
  });

  app.delete(`${base}/sync-sources/:id`, async (request) => {
    const { id } = parse(idParamSchema, request.params, "path parameters");
    await syncSources.remove(id);
    return { ok: true };
  });

  app.get(`${base}/sync-sources/:id/logs/:logId`, async (request) => {
    const { id, logId } = parse(logParamSchema, request.params, "path parameters");
    return syncSources.log(id, logId);
  });

  /** Loads a file into the source and synchronizes; `simulate` rolls it back. */
  app.post(`${base}/sync-sources/:id/run`, { bodyLimit: UPLOAD_BODY_LIMIT }, async (request) => {
    const { id } = parse(idParamSchema, request.params, "path parameters");
    return syncSources.run(id, parse(syncRunSchema, request.body, "request body"));
  });
}
