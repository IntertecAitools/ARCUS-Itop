import { apiClient } from '@/lib/api-client';
import { currentLanguage } from '@/lib/i18n';

/**
 * Second-language content (FUN-06): catalogue services, request types and
 * help articles have an Arabic version kept by the platform next to the
 * English one. A reader whose language is Arabic sees it where there is one.
 */

export type Translations = Record<string, Record<string, string>>;

/** Every Arabic text of a class, by record id; empty for English readers. */
export async function fetchTranslations(cls: string, portal: boolean): Promise<Translations> {
  const language = currentLanguage();
  if (language === 'en') return {};
  try {
    const path = portal ? `/portal/translations/${cls}` : `/translations/${cls}`;
    return (await apiClient.get<{ records: Translations }>(path, { query: { lang: language } })).records;
  } catch {
    // The English text is always there: a missing translation is never an error.
    return {};
  }
}

/** The row with each mapped field replaced by its translation, where there is one. */
export function localize<T extends object>(row: T, id: string | number, translations: Translations, fields: Partial<Record<string, keyof T>>): T {
  const t = translations[String(id)];
  if (!t) return row;
  const copy = { ...row } as Record<string, unknown>;
  for (const [field, prop] of Object.entries(fields)) if (prop && t[field]) copy[prop as string] = t[field];
  return copy as T;
}
