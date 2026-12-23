import { accounts, expect, signIn, test } from './support/fixtures';
import { isLive } from './support/target';

/**
 * Loading records from a file: pick it, see what was read, check it. The mock
 * reads CSV only; the other kinds of file are the BFF's own tests
 * (backend/test/table-files.test.ts).
 */
test('records → import a file, and see what was read before anything is written', async ({ page }) => {
  test.skip(isLive, 'Would need an import into a shared iTop.');

  await signIn(page, accounts.staff());
  await page.goto('/records/Organization/import');

  const input = page.getByLabel('File to import');
  await expect(input).toHaveAttribute('accept', /\.xls,.*\.ods.*\.docx,\.pdf/);
  await input.setInputFiles({ name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from('name;code\nAcme, Ltd;AC\nGlobex;GX\n') });

  await expect(page.getByText('customers.csv · Rows: 2 · Columns: 2')).toBeVisible();
  // The rows land in the text box as CSV, whatever the file was.
  await expect(page.getByRole('textbox').filter({ hasText: 'name,code' })).toHaveValue('name,code\n"Acme, Ltd",AC\nGlobex,GX\n');
  await expect(page.getByRole('button', { name: /check file/i })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('import.png'), fullPage: true });
});
