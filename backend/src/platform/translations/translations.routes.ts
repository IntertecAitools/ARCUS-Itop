import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import { LANGUAGES, TRANSLATABLE, type TranslationsService } from "./translations.service.js";

const classParam = z.object({ cls: z.enum(Object.keys(TRANSLATABLE) as [string, ...string[]]) });
const recordParam = classParam.extend({ id: z.string().regex(/^\d+$/, "id must be numeric") });
const languageParam = recordParam.extend({ language: z.enum(LANGUAGES) });
const fieldsBody = z.record(z.string(), z.string().max(60_000));
const listQuery = z.object({ lang: z.enum(LANGUAGES) });

/**
 * Second-language fields (FUN-06).
 *  GET  /api/translations/:cls?lang=ar        every translated record of a class (any signed-in reader)
 *  GET  /api/admin/translations/:cls/:id      a record's translations
 *  PUT  /api/admin/translations/:cls/:id/:language  replace one language's fields
 */
export function registerTranslationRoutes(app: FastifyInstance, translations: TranslationsService): void {
  app.get("/api/translations/:cls", async (request) => {
    const { cls } = parse(classParam, request.params, "path parameters");
    const { lang } = parse(listQuery, request.query, "query");
    return { class: cls, language: lang, records: await translations.forClass(cls, lang) };
  });

  app.get("/api/admin/translations/:cls/:id", async (request) => {
    const { cls, id } = parse(recordParam, request.params, "path parameters");
    return { class: cls, id, fields: TRANSLATABLE[cls], translations: await translations.get(cls, id) };
  });

  app.put("/api/admin/translations/:cls/:id/:language", async (request) => {
    const { cls, id, language } = parse(languageParam, request.params, "path parameters");
    const fields = parse(fieldsBody, request.body, "request body");
    return { class: cls, id, translations: await translations.set(cls, id, language, fields) };
  });
}
