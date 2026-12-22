import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { badRequest } from "../../core/errors.js";
import { identifierParam, parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { extractFilters, resolveViewOql } from "../objects/objects.routes.js";
import { parseCriteriaParam } from "../objects/criteria.js";
import { MAX_UPLOAD_BYTES, readTable, type UploadedTable } from "./table/index.js";
import { EXPORT_FORMATS, MAX_IMPORT_BYTES } from "./transfer.service.js";

/** Query keys the export interprets itself; anything else is a filter, as on the list. */
const EXPORT_RESERVED = new Set(["format", "q", "view", "oql", "fields", "page", "limit", "sort", "order", "criteria"]);

/** An uploaded file, base64-encoded (4/3 of its size) in JSON. */
export const UPLOAD_BODY_LIMIT = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024 * 1024;

const uploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  content: z.string().max(Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 16, `The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`),
  /** The sheet to read, when the file has several; unset, the first that looks like a list. */
  sheet: z.string().max(255).optional(),
});

/** Reads an uploaded file into headings and rows; nothing is kept. Shared by every import screen. */
export async function readUpload(body: unknown): Promise<UploadedTable> {
  const { fileName, content, sheet } = parse(uploadSchema, body, "request body");
  const bytes = Buffer.from(content, "base64");
  if (bytes.length === 0 && content.length > 0) throw badRequest("The file is not base64.");
  return readTable(fileName, bytes, sheet);
}

export function registerTransferRoutes(app: FastifyInstance, services: Services): void {
  /**
   * Download the rows a list shows -- same `view`, `q` and filters -- as CSV,
   * Excel or PDF, rendered by iTop's own exporter.
   */
  app.get("/api/objects/:class/export", async (request, reply) => {
    const { class: className } = parse(z.object({ class: identifierParam }), request.params, "path parameters");
    const query = parse(
      z.object({
        format: z.enum(EXPORT_FORMATS),
        q: z.string().max(200).optional(),
        view: z.string().max(120).regex(/^[A-Za-z0-9_:-]+$/).optional(),
        // No raw OQL, as on the list (objects.routes.ts).
        oql: z.undefined({ message: "Raw OQL is not accepted; export through a `view` id instead." }).optional(),
        fields: z.string().max(2_000).optional(),
        criteria: z.string().max(8_000).optional(),
      }),
      request.query,
      "query parameters",
    );

    const viewOql = await resolveViewOql(services, className, query.view);
    const oql = services.objects.queryFor(className, {
      ...(query.q !== undefined ? { q: query.q } : {}),
      ...(viewOql !== undefined ? { oql: viewOql } : {}),
      filters: extractFilters(request.query, EXPORT_RESERVED),
      criteria: parseCriteriaParam(query.criteria),
    });

    const file = await services.transfer.export(className, oql, query.format, query.fields);
    return reply
      .header("Content-Type", file.contentType)
      .header("Content-Disposition", `attachment; filename="${file.filename}"`)
      .header("X-Content-Type-Options", "nosniff")
      .send(Readable.fromWeb(file.body as unknown as NodeReadableStream));
  });

  /** Reads a file of any common kind for the import below, which takes CSV text. */
  app.post("/api/objects/:class/import/read", { bodyLimit: UPLOAD_BODY_LIMIT }, async (request) => {
    parse(z.object({ class: identifierParam }), request.params, "path parameters");
    return readUpload(request.body);
  });

  /**
   * CSV import. `simulate: true` checks every line and writes nothing -- the
   * preview step of iTop's import wizard; send the same body with `false` to
   * load it.
   */
  app.post(
    "/api/objects/:class/import",
    // CSV text travels in JSON, so this route needs more than the 1 MB default.
    { bodyLimit: MAX_IMPORT_BYTES + 64 * 1024 },
    async (request) => {
      const { class: className } = parse(z.object({ class: identifierParam }), request.params, "path parameters");
      const body = parse(
        z.object({
          csv: z.string(),
          simulate: z.boolean().default(true),
          reconciliationKeys: z.array(z.string().regex(/^[A-Za-z0-9_>-]+$/)).max(20).optional(),
          separator: z.string().length(1).optional(),
          qualifier: z.string().length(1).optional(),
          comment: z.string().max(500).optional(),
          mapping: z
            .array(z.string().regex(/^[A-Za-z0-9_>-]+$/).nullable())
            .max(500)
            .optional(),
        }),
        request.body,
        "request body",
      );
      return services.transfer.import(className, {
        csv: body.csv,
        simulate: body.simulate,
        ...(body.reconciliationKeys ? { reconciliationKeys: body.reconciliationKeys } : {}),
        ...(body.separator ? { separator: body.separator } : {}),
        ...(body.qualifier ? { qualifier: body.qualifier } : {}),
        ...(body.comment ? { comment: body.comment } : {}),
        ...(body.mapping ? { mapping: body.mapping } : {}),
      });
    },
  );
}
