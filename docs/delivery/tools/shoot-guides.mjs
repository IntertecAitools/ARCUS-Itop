#!/usr/bin/env node
/**
 * Screenshots for the DOC-02 guides, from the app running on its built-in
 * sample data (VITE_API_MODE=mock; the script turns on the sample tickets and
 * the light theme). Build and serve the frontend first (a production build:
 * the dev server is too slow on a first load):
 *
 *   cd frontend
 *   VITE_API_MODE=mock VITE_BFF_URL=http://127.0.0.1:4999/api VITE_APP_NAME=Arcus  *     VITE_PLATFORM_NAME="Service Desk" VITE_COMPANY_NAME=Arcus npx vite build --outDir dist-guides
 *   npx vite preview --outDir dist-guides --port 5183 --strictPort
 *
 * then, from the repository root:
 *
 *   node docs/delivery/tools/shoot-guides.mjs [http://localhost:5183]
 *
 * Delete frontend/dist-guides afterwards.
 * Writes docs/delivery/guides/img/*.png. Uses the frontend's Playwright.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const require = createRequire(join(root, 'frontend/package.json'));
const { chromium } = require('@playwright/test');

const BASE = (process.argv[2] || 'http://localhost:5183').replace(/\/$/, '');
const OUT = join(here, '../guides/img');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const NAV_TIMEOUT = 120_000;
const shots = [];

async function session(kind) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(NAV_TIMEOUT);
  await page.goto(`${BASE}/login`);
  await page.evaluate((k) => {
    sessionStorage.setItem('arcus.mock.session', JSON.stringify(k));
    sessionStorage.setItem('arcus.mock.seeded', 'true');
    localStorage.setItem('arcus.ui', JSON.stringify({ state: { sidebarCollapsed: false, theme: 'light', publicTheme: 'light' }, version: 0 }));
  }, kind);
  return page;
}

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(700);
}

async function shot(page, name, path, opts = {}) {
  try {
    if (path) await page.goto(`${BASE}${path}`);
    await settle(page);
    if (opts.before) await opts.before(page);
    await settle(page);
    await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: !!opts.full });
    shots.push(`ok   ${name} ${page.url().replace(BASE, '')}`);
  } catch (e) {
    shots.push(`FAIL ${name}: ${e.message.split('\n')[0]}`);
  }
}

/** Opens the first link under a list whose address starts with the prefix. */
const openFirst = (prefix) => async (page) => {
  const link = page.locator(`a[href^="${prefix}"]:not([href$="/new"]):not([href$="/import"])`).first();
  await link.click({ timeout: 5000 });
};

// --- signed out ------------------------------------------------------------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(NAV_TIMEOUT);
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => {
    sessionStorage.setItem('arcus.mock.session', JSON.stringify('none'));
    localStorage.setItem('arcus.ui', JSON.stringify({ state: { sidebarCollapsed: false, theme: 'light', publicTheme: 'light' }, version: 0 }));
  });
  await shot(page, 'sign-in', '/login');
  await shot(page, 'forgot-password', '/forgot-password');
  await ctx.close();
}

// --- agent (staff app) -------------------------------------------------------
{
  const page = await session('admin');
  await shot(page, 'agent-dashboard', '/dashboard');
  await shot(page, 'agent-incidents', '/incidents');
  await shot(page, 'agent-incident-new', '/incidents/new');
  await shot(page, 'agent-incident-detail', '/incidents', { before: async (p) => { await p.getByText('I-0010', { exact: false }).first().click({ timeout: 10000 }); } });
  await shot(page, 'agent-team-queue', '/team-queue');
  await shot(page, 'agent-requests', '/records/UserRequest');
  await shot(page, 'agent-approvals', '/approvals');
  await shot(page, 'agent-sla', '/sla');
  await shot(page, 'agent-knowledge', '/knowledge');
  await shot(page, 'agent-problem-trends', '/problem-trends');
  await shot(page, 'agent-problems', '/records/Problem');
  await shot(page, 'agent-changes-cab', '/cab');
  await shot(page, 'agent-change-calendar', '/change-calendar');
  await shot(page, 'agent-drafts', '/drafts');
  await shot(page, 'agent-time-logged', '/time-logged');
  await shot(page, 'agent-queries', '/queries');
  await shot(page, 'agent-cis', '/records/Server');
  await shot(page, 'agent-command-palette', '/dashboard', {
    before: async (p) => { await p.keyboard.press('Control+k'); },
  });
  await page.context().close();
}

// --- end user (portal) -------------------------------------------------------
{
  const page = await session('portal');
  await shot(page, 'portal-home', '/portal');
  await shot(page, 'portal-new', '/portal/new');
  await shot(page, 'portal-requests', '/portal/requests');
  await shot(page, 'portal-request', '/portal/requests/101');
  await shot(page, 'portal-help', '/portal/help');
  await shot(page, 'portal-article', '/portal/help', { before: openFirst('/portal/help/') });
  await shot(page, 'portal-approvals', '/portal/approvals');
  await shot(page, 'portal-profile', '/portal/profile');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'portal-home-phone', '/portal');
  await page.context().close();
}

await browser.close();
console.log(shots.join('\n'));
