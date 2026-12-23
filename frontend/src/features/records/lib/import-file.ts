import type { UploadedTable } from '../types';

/** What the file dialog offers: every kind the server converts (backend/src/platform/transfer/table). */
export const IMPORT_FILE_TYPES =
  '.xlsx,.xlsm,.xlsb,.xls,.xltx,.csv,.tsv,.txt,.ods,.fods,.numbers,.dbf,.slk,.json,.ndjson,.jsonl,.xml,.html,.htm,.docx,.pdf';

/** The server's own limit; checked here too, so nobody waits for an upload that will be refused. */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

/** A browser File as base64, for the BFF's file reader. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

/** The file's table as comma-separated text, which is what iTop's own import takes. */
export function tableToCsv(table: Pick<UploadedTable, 'headings' | 'rows'>): string {
  const cell = (value: string) => (/[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replace(/"/g, '""')}"` : value);
  return [table.headings, ...table.rows].map((row) => row.map(cell).join(',')).join('\n') + '\n';
}
