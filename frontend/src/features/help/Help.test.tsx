import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import '@/lib/i18n';
import { ar } from '@/lib/i18n/locales/ar';
import { en } from '@/lib/i18n/locales/en';
import { renderWithProviders, screen, waitFor } from '@/test/render';
import { HelpCenter } from './components/HelpCenter';
import { HelpPanel } from './components/HelpPanel';
import { TourOverlay } from './components/TourOverlay';
import { topicFor, TOPICS } from './model/topics';
import { TOURS, useTourStore } from './model/tours';

function Shell() {
  return (
    <div>
      <aside data-tour="sidebar">nav</aside>
      <button data-tour="search">search</button>
      <button data-tour="help">help</button>
      <div data-tour="user-menu">me</div>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  useTourStore.setState({ seen: {}, active: null, step: 0, helpOpen: false });
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('help topics', () => {
  it('picks the topic from the first path segment', () => {
    expect(topicFor('/incidents/42')).toBe('incidents');
    expect(topicFor('/team-queue')).toBe('team-queue');
    expect(topicFor('/somewhere-else')).toBe('general');
    expect(topicFor('/')).toBe('general');
  });

  it('has every topic and tour step in English and Arabic', () => {
    for (const id of [...TOPICS, 'general'] as const) {
      expect(en.help.topics[id].title).toBeTruthy();
      expect(ar.help.topics[id].body).toBeTruthy();
      expect(ar.help.topics[id].body).not.toBe(en.help.topics[id].body);
    }
    for (const steps of Object.values(TOURS)) {
      for (const s of steps) {
        const [, , tour, step] = s.key.split('.') as [string, string, 'welcome' | 'page', string];
        const enStep = (en.help.tour[tour] as Record<string, { title: string }>)[step];
        const arStep = (ar.help.tour[tour] as Record<string, { title: string }>)[step];
        expect(enStep?.title).toBeTruthy();
        expect(arStep?.title).toBeTruthy();
      }
    }
  });
});

describe('help panel', () => {
  it('explains the current page, in Arabic too', async () => {
    useTourStore.setState({ helpOpen: true });
    renderWithProviders(<HelpPanel />, { route: '/incidents' });
    expect(screen.getByRole('heading', { name: en.help.topics.incidents.title })).toBeInTheDocument();
    await i18n.changeLanguage('ar');
    expect(await screen.findByRole('heading', { name: ar.help.topics.incidents.title })).toBeInTheDocument();
  });

  it('starts a tour and closes itself', async () => {
    useTourStore.setState({ helpOpen: true });
    renderWithProviders(<HelpPanel />, { route: '/dashboard' });
    await userEvent.click(screen.getByRole('button', { name: en.help.startWelcome }));
    expect(useTourStore.getState().active).toBe('welcome');
    expect(useTourStore.getState().helpOpen).toBe(false);
    expect(screen.queryByTestId('help-panel')).not.toBeInTheDocument();
  });
});

describe('tours', () => {
  it('walks the welcome tour step by step and remembers it was seen', async () => {
    renderWithProviders(
      <>
        <Shell />
        <TourOverlay />
      </>,
    );
    useTourStore.getState().start('welcome');
    expect(await screen.findByRole('dialog')).toHaveTextContent(en.help.tour.welcome.sidebar.title);
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: en.help.tour.next }));
    expect(screen.getByRole('dialog')).toHaveTextContent(en.help.tour.welcome.search.title);
    await userEvent.click(screen.getByRole('button', { name: en.help.tour.back }));
    expect(screen.getByRole('dialog')).toHaveTextContent(en.help.tour.welcome.sidebar.title);
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole('button', { name: en.help.tour.next }));
    await userEvent.click(screen.getByRole('button', { name: en.help.tour.done }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useTourStore.getState().seen.welcome).toBe(true);
  });

  it('skips steps whose element is not on the page, and Esc ends the tour', async () => {
    renderWithProviders(
      <>
        <h1 data-tour="page-title">Incidents</h1>
        <TourOverlay />
      </>,
    );
    useTourStore.getState().start('page');
    expect(await screen.findByText('Step 1 of 1')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useTourStore.getState().seen.page).toBe(true);
  });

  it('offers the welcome tour once, on first use, when the flag is on', async () => {
    renderWithProviders(
      <>
        <Shell />
        <HelpCenter />
      </>,
    );
    expect(await screen.findByRole('dialog', {}, { timeout: 3000 })).toHaveTextContent(en.help.tour.welcome.sidebar.title);
    await userEvent.click(screen.getByRole('button', { name: en.help.tour.skip }));
    await waitFor(() => expect(useTourStore.getState().seen.welcome).toBe(true));
  });
});
