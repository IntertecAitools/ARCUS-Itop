import { badRequest } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import type { DocStore } from "../../shared/doc-store.js";

/**
 * Second-language fields (FUN-06) for content people read: catalogue
 * services and request types, knowledge articles and their categories, SLA
 * names. The system of record has one text per field, so the English text
 * stays there and the platform keeps the other language next to the record,
 * keyed by its class and id. A reader whose language is Arabic gets the
 * Arabic text where there is one and the English where there is not.
 */

export const LANGUAGES = ["ar"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Which fields of which records can carry a second language. */
export const TRANSLATABLE: Record<string, readonly string[]> = {
  Service: ["name", "description"],
  ServiceSubcategory: ["name", "description"],
  ServiceFamily: ["name"],
  FAQ: ["title", "summary", "description"],
  FAQCategory: ["name"],
  KnownError: ["name", "symptom", "workaround", "solution"],
  SLA: ["name"],
};

export type TranslationBody = Partial<Record<Language, Record<string, string>>>;

const KIND = "translation";
const MAX = 60_000;

export const isLanguage = (value: unknown): value is Language => (LANGUAGES as readonly string[]).includes(String(value));

export class TranslationsService {
  constructor(private readonly store: DocStore) {}

  private tenant(): string {
    return currentTenant()?.id ?? "";
  }

  private static check(cls: string, fields: Record<string, string>): void {
    const allowed = TRANSLATABLE[cls];
    if (!allowed) throw badRequest(`${cls} records have no second-language fields.`);
    for (const [k, v] of Object.entries(fields)) {
      if (!allowed.includes(k)) throw badRequest(`${cls} has no translatable field "${k}". Fields: ${allowed.join(", ")}.`);
      if (typeof v !== "string" || v.length > MAX) throw badRequest(`"${k}" must be text of at most ${MAX} characters.`);
    }
  }

  async get(cls: string, id: string): Promise<TranslationBody> {
    return (await this.store.get<TranslationBody>(this.tenant(), KIND, `${cls}:${id}`))?.body ?? {};
  }

  /** Replaces one language's fields of a record; empty values are dropped, nothing left removes it. */
  async set(cls: string, id: string, language: Language, fields: Record<string, string>): Promise<TranslationBody> {
    TranslationsService.check(cls, fields);
    const body = await this.get(cls, id);
    const kept = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    if (Object.keys(kept).length) body[language] = kept;
    else delete body[language];
    const key = `${cls}:${id}`;
    if (Object.keys(body).length === 0) await this.store.delete(this.tenant(), KIND, key);
    else await this.store.put(this.tenant(), KIND, key, body, currentCaller()?.login ?? "system");
    return body;
  }

  /** Every translated record of a class, by id, in one language. */
  async forClass(cls: string, language: Language): Promise<Record<string, Record<string, string>>> {
    const rows = await this.store.list<TranslationBody>(this.tenant(), KIND, `${cls}:`);
    const out: Record<string, Record<string, string>> = {};
    for (const row of rows) {
      const fields = row.body[language];
      if (fields) out[row.key.slice(cls.length + 1)] = fields;
    }
    return out;
  }

  /**
   * The rows with their fields in `language` where translated: `idOf` reads
   * a row's id, `fields` maps our field names to the row's property names.
   */
  async overlay<T extends object>(
    cls: string,
    language: string | undefined,
    rows: T[],
    idOf: (row: T) => string,
    fields: Record<string, keyof T>,
  ): Promise<T[]> {
    if (!isLanguage(language) || rows.length === 0) return rows;
    const byId = await this.forClass(cls, language);
    return rows.map((row) => {
      const t = byId[idOf(row)];
      if (!t) return row;
      const copy = { ...row };
      for (const [field, prop] of Object.entries(fields)) if (t[field]) (copy as Record<string, unknown>)[prop as string] = t[field];
      return copy;
    });
  }
}

/** The reader's language from `?lang=` or Accept-Language; undefined for English. */
export function readerLanguage(query: unknown, acceptLanguage: string | undefined): Language | undefined {
  const fromQuery = (query as { lang?: unknown } | undefined)?.lang;
  if (fromQuery !== undefined) return isLanguage(fromQuery) ? fromQuery : undefined;
  const first = (acceptLanguage ?? "").split(",")[0]?.trim().toLowerCase().slice(0, 2);
  return isLanguage(first) ? first : undefined;
}
