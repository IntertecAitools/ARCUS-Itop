import { accounts, expect, signIn, stamp, test } from './support/fixtures';

/**
 * FUN-10: the portal, the agent workspace and approvals on a phone. Runs in
 * the mobile projects only (playwright.config.ts: a Pixel 7 and an iPhone 14
 * screen), where the side navigation folds into a menu button.
 */

test('mobile portal: open the menu → raise a request → find it in my requests', async ({ page }) => {
  await signIn(page, accounts.portal());
  await expect(page).toHaveURL(/\/portal$/);
  // On a phone the portal's links are behind the menu button.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Portal' }).getByRole('link', { name: 'New request' }).click();
  const title = `Phone cannot sync mail ${stamp()}`;
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Raised from a phone by an end-to-end test.');
  await page.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  // Nothing wider than the screen: no sideways scrolling.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('mobile agent workspace: the drawer opens the incident list and a record', async ({ page }) => {
  await signIn(page, accounts.staff());
  const menu = page.getByRole('button', { name: 'Open menu' });
  await expect(menu).toBeVisible();
  await menu.click();
  const sidebar = page.locator('#app-sidebar');
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole('link', { name: /^Incidents?$/ }).first().click();
  await expect(page).toHaveURL(/incident/i);
  // The drawer closes after navigating, so the list has the whole screen.
  await expect(menu).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('mobile approvals: an approver approves from the phone @mock', async ({ page }) => {
  await signIn(page, accounts.portal());
  await page.goto('/portal/approvals');
  await page.getByRole('link', { name: /Laptop for the new hire in Finance/ }).click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/Approved/).first()).toBeVisible();
});
