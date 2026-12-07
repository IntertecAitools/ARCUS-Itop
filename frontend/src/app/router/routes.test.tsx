import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MemoryRouter, useLocation, useRoutes } from 'react-router-dom';
import { configure, render, screen, waitFor } from '@/test/render';
import { AppProviders } from '@/app/providers/AppProviders';
import { useSessionStore } from '@/stores/session.store';
import { routeObjects } from './routes';

/**
 * Every screen, opened the way a person opens it: the real route table, the
 * sign-in guard, the shell (top bar, sidebar, command palette), the edition
 * gate and the page, against the same mock API the browser uses. A screen
 * that crashes, falls through to "Page not found", or never shows its data
 * fails here.
 *
 * Screens whose API the mocks do not serve yet (saved queries, users, audit)
 * are not listed: they would only show their error state.
 */

beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
  // jsdom has no matchMedia: a wide screen, so the sidebar shows as a rail.
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  useSessionStore.getState().clear();
  sessionStorage.clear();
});

/** Where the app is now (after any redirect). */
let pathname = '';

function Routes() {
  pathname = useLocation().pathname;
  return useRoutes(routeObjects);
}

// The same route table as the browser's router, under MemoryRouter: a data
// router builds a fetch Request per navigation, which Node's fetch refuses
// with jsdom's AbortSignal.
function open(url: string, signedOut: boolean) {
  // The mock BFF's session (mocks/handlers/auth.ts): absent means the administrator.
  if (signedOut) sessionStorage.setItem('arcus.mock.session', JSON.stringify('none'));
  render(
    <AppProviders>
      <MemoryRouter initialEntries={[url]}>
        <Routes />
      </MemoryRouter>
    </AppProviders>,
  );
}

interface Screen {
  url: string;
  /** The page's main heading. */
  heading: string | RegExp;
  /** Something that only shows once the page's data has loaded. */
  text?: string | RegExp;
  signedOut?: boolean;
  /** The heading's level, when it is not the page's h1. */
  level?: number;
  /** Where the screen ends up, when it redirects. */
  lands?: string;
}

const SCREENS: Screen[] = [
  // Public pages.
  { url: '/', heading: 'Clear signal. Faster fixes.', level: 2, signedOut: true },
  { url: '/register', heading: 'Intertec Servicedesk', signedOut: true },

  // The staff shell.
  { url: '/dashboard', heading: /^Good (morning|afternoon|evening), Mock Administrator$/, text: 'Recent Incidents' },
  { url: '/approvals', heading: 'Approvals', text: 'Laptop for the new hire in Finance' },
  { url: '/approvals/7', heading: 'Laptop for the new hire in Finance', text: 'Approvers' },
  // The mock seeds no incidents unless its `seeded` flag is on: the empty queue.
  { url: '/incidents', heading: 'Incidents', text: 'No incidents yet' },
  { url: '/incidents/new', heading: 'Create a new incident' },
  // An incident opens on the full record screen (which, with no incidents seeded, says so).
  { url: '/incidents/1042', heading: 'Record not found', lands: '/records/Incident/1042', text: 'Back to Incident' },
  { url: '/team-queue', heading: 'My team’s queue', text: 'Waiting to be taken' },
  { url: '/drafts', heading: 'My drafts' },
  { url: '/time-logged', heading: 'Time logged', text: 'Per agent' },
  { url: '/records', heading: 'Records' },
  { url: '/records/Organization', heading: 'Organization', text: 'Contoso Facilities' },
  { url: '/records/Organization/2', heading: 'Northwind Traders' },
  { url: '/records/UserRequest/new', heading: 'New UserRequest', text: 'Fields' },
  { url: '/records/Organization/import', heading: 'Import Organization' },
  { url: '/knowledge', heading: 'Knowledge' },
  { url: '/modules', heading: 'Modules' },
  { url: '/organisation', heading: 'Organisation admin · Northwind', text: 'Add organisation' },
  { url: '/notifications', heading: 'Notifications', text: 'Email to' },
  { url: '/request-forms', heading: 'Request forms', text: 'Network access' },
  { url: '/request-forms/service/1', heading: 'Network access', text: 'Preview' },
  { url: '/data-import/sync-sources', heading: 'Sync sources' },
  { url: '/event-console', heading: 'Event console', text: 'Faults' },
  { url: '/report-schedules', heading: 'Scheduled reports' },
  { url: '/change-risk', heading: 'Change risk questions', text: 'Scoring' },
  { url: '/change-blackouts', heading: 'Change blackout windows', text: 'New window' },
  { url: '/knowledge-settings', heading: /knowledge/i },
  { url: '/licences', heading: /licen/i },

  // The self-service portal (staff may open it too).
  { url: '/portal', heading: 'Hello, Mock', text: 'Your open requests' },
  { url: '/portal/requests', heading: 'My requests', text: 'R-000101' },
  { url: '/portal/requests/101', heading: 'Laptop will not connect to the VPN', text: 'Conversation' },
  { url: '/portal/new', heading: 'New request', text: '1. What is it about?' },
  { url: '/portal/help', heading: 'Knowledge base', text: 'Network' },
  { url: '/portal/profile', heading: 'My profile' },
  { url: '/portal/approvals', heading: 'Approvals' },
];

describe('every screen opens on its route', () => {
  it.each(SCREENS)('$url', async ({ url, heading, text, signedOut = false, level = 1, lands }) => {
    open(url, signedOut);
    expect(await screen.findByRole('heading', { name: heading, level })).toBeInTheDocument();
    if (text) expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
    // Still where it was opened: no guard bounced it to sign-in or elsewhere.
    expect(pathname).toBe(lands ?? url.split('?')[0]);
    expect(screen.queryByText('Page not found')).not.toBeInTheDocument();
    expect(screen.queryByText(/Unexpected Application Error/)).not.toBeInTheDocument();
  }, 30_000);

  it('sends a signed-out visitor from a staff screen to sign-in', async () => {
    open('/dashboard', true);
    await screen.findByRole('button', { name: /sign in/i });
    await waitFor(() => expect(pathname).toBe('/login'));
  }, 30_000);

  it('answers an unknown address with "Page not found" inside the shell', async () => {
    open('/no-such-screen', false);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  }, 30_000);
});
