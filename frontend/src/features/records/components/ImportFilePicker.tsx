import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Select } from '@/components/ui';
import { intlLocale } from '@/lib/i18n';
import { fileToBase64, IMPORT_FILE_TYPES, MAX_IMPORT_FILE_BYTES } from '../lib/import-file';
import type { ReadFileRequest, UploadedTable } from '../types';

/**
 * Picks a file of any common kind and has the server read it into rows,
 * whatever it is: Excel, CSV, LibreOffice, JSON, XML, a Word or PDF table.
 * Says what was read and lets another sheet be picked. Shared by every
 * import screen.
 */
export function ImportFilePicker({
  label,
  disabled = false,
  read,
  onStart,
  onTable,
}: {
  /** The input's accessible name. */
  label: string;
  disabled?: boolean;
  read: (request: ReadFileRequest) => Promise<UploadedTable>;
  /** A file or sheet was picked: what came from the last one is stale. */
  onStart: () => void;
  onTable: (table: UploadedTable) => void;
}) {
  const { t } = useTranslation();
  const [file, setFile] = useState<{ fileName: string; content: string } | null>(null);
  const [table, setTable] = useState<UploadedTable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // Only the last pick counts: an earlier, slower file must not replace it.
  const pick = useRef(0);

  const start = async (get: () => Promise<{ fileName: string; content: string }>, sheet?: string) => {
    const mine = ++pick.current;
    onStart();
    setError(null);
    setReading(true);
    if (sheet === undefined) setTable(null);
    try {
      const chosen = await get();
      const result = await read({ ...chosen, ...(sheet !== undefined ? { sheet } : {}) });
      if (mine !== pick.current) return;
      setFile(chosen);
      setTable(result);
      onTable(result);
    } catch (problem) {
      if (mine !== pick.current) return;
      setTable(null);
      setError(problem instanceof Error ? problem.message : t('importFile.failed'));
    } finally {
      if (mine === pick.current) setReading(false);
    }
  };

  const choose = (chosen: File) =>
    void start(async () => {
      if (chosen.size > MAX_IMPORT_FILE_BYTES) throw new Error(t('importFile.tooBig', { mb: MAX_IMPORT_FILE_BYTES / 1024 / 1024 }));
      return { fileName: chosen.name, content: await fileToBase64(chosen) };
    });

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5 text-[13px]">
      <input
        type="file"
        accept={IMPORT_FILE_TYPES}
        aria-label={label}
        disabled={disabled}
        // The same file, corrected and picked again, must count as a new pick.
        onClick={(e) => {
          e.currentTarget.value = '';
        }}
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          if (chosen) choose(chosen);
        }}
      />
      <p className="text-[12px] text-ink-muted">{t('importFile.kinds')}</p>
      {reading ? (
        <p role="status" className="text-ink-muted">
          {t('importFile.reading')}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-critical-ink">
          {error}
        </p>
      ) : null}
      {table ? (
        <p className="text-ink-secondary">
          {[
            table.fileName,
            ...(table.sheet && !table.sheets ? [t('importFile.sheet', { name: table.sheet })] : []),
            t('importFile.rows', { n: table.rows.length.toLocaleString(intlLocale()) }),
            t('importFile.columns', { n: table.headings.length }),
          ].join(' · ')}
        </p>
      ) : null}
      {table?.sheets && file ? (
        <label className="flex items-center gap-2 text-ink">
          {t('importFile.pickSheet')}
          <Select
            className="h-8 w-56"
            value={table.sheet ?? ''}
            disabled={reading}
            onChange={(e) => void start(() => Promise.resolve(file), e.target.value)}
            options={table.sheets.map((name) => ({ value: name, label: name }))}
          />
        </label>
      ) : null}
      {table && table.headingLine > 1 ? (
        <p className="text-ink-muted">{t('importFile.skipped', { line: table.headingLine })}</p>
      ) : null}
      {table?.kind === 'pdf' ? <p className="text-warning-ink">{t('importFile.pdf')}</p> : null}
    </div>
  );
}
