import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';

const url = (path: string) => `${env.bffUrl}${path}`;

/**
 * Arabic second-language fields (FUN-06) and the shipped UAE / KSA holiday
 * calendars (FUN-07), as the BFF answers them.
 */
const translations: Record<string, Record<string, { ar?: Record<string, string> }>> = {
  Service: { '1': { ar: { name: 'الوصول إلى الشبكة', description: 'الشبكة اللاسلكية وVPN والوصول عن بعد.' } } },
  ServiceSubcategory: { '11': { ar: { name: 'الشبكة الافتراضية الخاصة' } } },
  FAQ: { '1': { ar: { title: 'كيف أعيد تعيين كلمة المرور؟', summary: 'استخدم تغيير كلمة المرور في ملفي.' } } },
};

const FIELDS: Record<string, string[]> = {
  Service: ['name', 'description'],
  ServiceSubcategory: ['name', 'description'],
  FAQ: ['title', 'summary', 'description'],
  KnownError: ['name', 'symptom', 'workaround', 'solution'],
};

const records = (cls: string) =>
  Object.fromEntries(Object.entries(translations[cls] ?? {}).flatMap(([id, t]) => (t.ar ? [[id, t.ar]] : [])));

export const contentLanguageHandlers = [
  http.get(url('/portal/translations/:cls'), ({ params }) =>
    HttpResponse.json({ class: params.cls, language: 'ar', records: records(String(params.cls)) }),
  ),
  http.get(url('/translations/:cls'), ({ params }) =>
    HttpResponse.json({ class: params.cls, language: 'ar', records: records(String(params.cls)) }),
  ),
  http.get(url('/admin/translations/:cls/:id'), ({ params }) =>
    HttpResponse.json({
      class: params.cls,
      id: params.id,
      fields: FIELDS[String(params.cls)] ?? [],
      translations: translations[String(params.cls)]?.[String(params.id)] ?? {},
    }),
  ),
  http.put(url('/admin/translations/:cls/:id/:language'), async ({ params, request }) => {
    const body = (await request.json()) as Record<string, string>;
    const cls = String(params.cls);
    translations[cls] ??= {};
    translations[cls][String(params.id)] = { ar: Object.fromEntries(Object.entries(body).filter(([, v]) => v.trim())) };
    return HttpResponse.json({ class: cls, id: params.id, translations: translations[cls][String(params.id)] });
  }),
  http.post(url('/admin/business-hours/regional/calendars/:id/apply'), ({ params }) =>
    HttpResponse.json({ id: '9', added: params.id === 'ae' ? 18 : 11, skipped: 0, provisional: params.id === 'ae' ? 12 : 9 }),
  ),
];
