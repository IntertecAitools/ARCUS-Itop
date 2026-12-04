import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parse } from "../../core/validate.js";
import { LANGUAGES, TRANSLATABLE, type TranslationsService } from "./translations.service.js";

const classParam = z.object({ cls: z.enum(Object.keys(TRANSLATABLE) as [string, ...string[]]) });
const portalClassParam = z.object({ cls: z.enum(["Service", "ServiceSubcategory", "ServiceFamily", "FAQ", "FAQCategory"]) });
const recordParam = classParam.extend({ id: z.string().regex(/^\d+$/, "id must be numeric") });
const languageParam = recordParam.extend({ language: z.enum(LANGUAGES) });
const fieldsBody = z.record(z.string(), z.string().max(60_000));
const listQuery = z.object({ lang: z.enum(LANGUAGES) });

/**
 * Second-language fields (FUN-06).
 *  GET  /api/translations/:cls?lang=ar        every translated record of a class (any signed-in staff)
 *  GET  /api/portal/translations/:cls?lang=ar the same for the portal (catalogue and help articles only)
 *  GET  /api/admin/translations/:cls/:id      a record's translations
 *  PUT  /api/admin/translations/:cls/:id/:language  replace one language's fields
 */
export function registerTranslationRoutes(app: FastifyInstance, translations: TranslationsService): void {
  const list = (portal: boolean) => async (request: { params: unknown; query: unknown }) => {
    const { cls } = parse(portal ? portalClassParam : classParam, request.params, "path parameters");
    const { lang } = parse(listQuery, request.query, "query");
    return { class: cls, language: lang, records: await translations.forClass(cls, lang) };
  };
  app.get("/api/translations/:cls", list(false));
  // End users reach only /api/portal/*: the catalogue and help articles they see.
  app.get("/api/portal/translations/:cls", list(true));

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
