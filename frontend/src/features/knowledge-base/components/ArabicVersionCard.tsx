import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, CardBody, CardHeader } from '@/components/ui';
import { apiClient } from '@/lib/api-client';

interface RecordTranslations {
  fields: string[];
  translations: { ar?: Record<string, string> };
}

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  title: 'Title',
  summary: 'Summary',
  description: 'Text',
  symptom: 'Symptom',
  workaround: 'Workaround',
  solution: 'Solution',
};

const CONTROL =
  'w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-ring/40';

/**
 * The Arabic version of a record's text (FUN-06): readers whose language is
 * Arabic see it in the portal and the knowledge base; empty fields fall back
 * to the English text. Shown to administrators (the API refuses others, and
 * the card then stays hidden).
 */
export function ArabicVersionCard({ recordClass, id }: { recordClass: string; id: string }) {
  const key = ['translations', recordClass, id];
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiClient.get<RecordTranslations>(`/admin/translations/${recordClass}/${id}`),
    retry: false,
  });
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    if (query.data) setValues(query.data.translations.ar ?? {});
  }, [query.data]);
  const save = useMutation({
    mutationFn: () => apiClient.put(`/admin/translations/${recordClass}/${id}/ar`, values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (!query.data) return null;
  return (
    <Card>
      <CardHeader title="Arabic version" subtitle="Shown to readers whose language is Arabic. Leave a field empty to show the English text." />
      <CardBody>
        <form
          aria-label="Arabic version"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {query.data.fields.map((field) => (
            <label key={field} className="block text-[13px] text-ink-secondary">
              {FIELD_LABEL[field] ?? field}
              <textarea
                dir="rtl"
                lang="ar"
                rows={field === 'name' || field === 'title' ? 1 : 4}
                className={`${CONTROL} mt-1`}
                value={values[field] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
              />
            </label>
          ))}
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" loading={save.isPending}>
              Save Arabic version
            </Button>
            {save.isSuccess ? <span role="status" className="text-[12px] text-ink-secondary">Saved.</span> : null}
            {save.isError ? (
              <span role="alert" className="text-[12px] text-critical-ink">
                {save.error instanceof Error ? save.error.message : 'Not saved.'}
              </span>
            ) : null}
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
