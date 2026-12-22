import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, screen } from '@/test/render';
import { IMPORT_FILE_TYPES, MAX_IMPORT_FILE_BYTES, fileToBase64, tableToCsv } from '../lib/import-file';
import type { ReadFileRequest, UploadedTable } from '../types';
import { ImportFilePicker } from './ImportFilePicker';

const TABLE: UploadedTable = { fileName: 'people.xlsx', kind: 'spreadsheet', headingLine: 1, headings: ['Name', 'Email'], rows: [['Ann', 'ann@x.test']] };

function setup(read: (request: ReadFileRequest) => Promise<UploadedTable>) {
  const onStart = vi.fn();
  const onTable = vi.fn();
  renderWithProviders(<ImportFilePicker label="File" read={read} onStart={onStart} onTable={onTable} />);
  return { user: userEvent.setup({ delay: null, applyAccept: true }), input: screen.getByLabelText<HTMLInputElement>('File'), onStart, onTable };
}

describe('ImportFilePicker', () => {
  it('sends any file to the server and says what was read', async () => {
    const read = vi.fn().mockResolvedValue({ ...TABLE, sheet: 'Staff' });
    const { user, input, onStart, onTable } = setup(read);
    await user.upload(input, new File(['x'], 'people.xls'));
    expect(await screen.findByText('people.xlsx · sheet “Staff” · Rows: 1 · Columns: 2')).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith({ fileName: 'people.xls', content: btoa('x') });
    expect(onStart).toHaveBeenCalledOnce();
    expect(onTable).toHaveBeenCalledWith(expect.objectContaining({ headings: ['Name', 'Email'] }));
  });

  it('reads another sheet of the same file', async () => {
    const read = vi.fn(({ sheet }: ReadFileRequest) => Promise.resolve({ ...TABLE, sheet: sheet ?? 'People', sheets: ['People', 'Teams'] }));
    const { user, input, onStart, onTable } = setup(read);
    await user.upload(input, new File(['x'], 'people.xlsx'));
    const sheets = await screen.findByLabelText('Sheet');
    expect(sheets).toHaveValue('People');
    await user.selectOptions(sheets, 'Teams');
    expect(await screen.findByLabelText('Sheet')).toHaveValue('Teams');
    expect(read).toHaveBeenLastCalledWith({ fileName: 'people.xlsx', content: btoa('x'), sheet: 'Teams' });
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onTable).toHaveBeenCalledTimes(2);
  });

  it('tells about skipped lines and doubtful PDFs', async () => {
    const { user, input } = setup(() => Promise.resolve({ ...TABLE, kind: 'pdf', headingLine: 4 }));
    await user.upload(input, new File(['x'], 'people.pdf'));
    expect(await screen.findByText(/headings were found on line 4/)).toBeInTheDocument();
    expect(screen.getByText(/check the rows carefully/)).toBeInTheDocument();
  });

  it('shows why a file was refused, and never uploads one that is too big', async () => {
    const read = vi.fn().mockRejectedValue(new Error('This is a picture, and the import can’t read text in pictures.'));
    const { user, input, onTable } = setup(read);
    await user.upload(input, new File(['x'], 'scan.pdf'));
    expect(await screen.findByRole('alert')).toHaveTextContent('This is a picture');
    const big = new File(['x'], 'big.csv');
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_FILE_BYTES + 1 });
    await user.upload(input, big);
    expect(await screen.findByText(/larger than 10 MB/)).toBeInTheDocument();
    expect(read).toHaveBeenCalledOnce();
    expect(onTable).not.toHaveBeenCalled();
  });

  it('keeps the last file picked when an earlier one answers later', async () => {
    let answerFirst: (table: UploadedTable) => void = () => undefined;
    const read = vi.fn(({ fileName }: ReadFileRequest) =>
      fileName === 'slow.csv' ? new Promise<UploadedTable>((resolve) => (answerFirst = resolve)) : Promise.resolve({ ...TABLE, fileName }),
    );
    const { user, input, onTable } = setup(read);
    await user.upload(input, new File(['x'], 'slow.csv'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    await user.upload(input, new File(['x'], 'quick.csv'));
    expect(await screen.findByText(/quick\.csv/)).toBeInTheDocument();
    answerFirst({ ...TABLE, fileName: 'slow.csv' });
    await Promise.resolve();
    expect(screen.queryByText(/slow\.csv/)).not.toBeInTheDocument();
    expect(onTable).toHaveBeenCalledOnce();
  });
});

describe('import files', () => {
  it('turns bytes into base64 and a table into CSV that reads back the same', async () => {
    expect(await fileToBase64(new Blob(['name\nweb-01\n']))).toBe(btoa('name\nweb-01\n'));
    expect(tableToCsv({ headings: ['name', 'note'], rows: [['a,b', 'say "hi"\nthere'], [' x', '']] })).toBe('name,note\n"a,b","say ""hi""\nthere"\n" x",\n');
  });

  it('offers the kinds the server reads', () => {
    for (const kind of ['.xls', '.xlsx', '.csv', '.ods', '.json', '.xml', '.docx', '.pdf']) expect(IMPORT_FILE_TYPES.split(',')).toContain(kind);
  });
});
